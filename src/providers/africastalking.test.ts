import { afterEach, describe, expect, it, vi } from "vitest";
import { africasTalkingProvider, messagingUrl } from "./africastalking.js";

// Responses in the shape the Africa's Talking messaging API documents (not captured
// from a live call: no account is set up yet).
const ACCEPTED = {
  SMSMessageData: {
    Message: "Sent to 1/1 Total Cost: NGN 2.2000",
    Recipients: [
      { statusCode: 101, number: "+23480XXXXXXX", status: "Success", cost: "NGN 2.2000", messageId: "ATXid_1" },
    ],
  },
};
const REJECTED = {
  SMSMessageData: {
    Message: "Sent to 0/1 Total Cost: 0",
    Recipients: [{ statusCode: 405, number: "+23480XXXXXXX", status: "UserInBlacklist", cost: "0" }],
  },
};

function provider(response: unknown, status = 201) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(response), { status })) as unknown as typeof globalThis.fetch;
  const onSendError = vi.fn();
  const p = africasTalkingProvider({
    username: "coop",
    apiKey: "key-123",
    sender: "COOPQ",
    webhookToken: "t".repeat(24),
    fetch,
    onSendError,
  });
  return { p, fetch: vi.mocked(fetch), onSendError };
}

function providerWithFetch(fetchImpl: typeof globalThis.fetch) {
  const onSendError = vi.fn();
  const p = africasTalkingProvider({
    username: "coop",
    apiKey: "key-123",
    sender: "COOPQ",
    webhookToken: "t".repeat(24),
    fetch: fetchImpl,
    onSendError,
  });
  return { p, onSendError };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("africasTalkingProvider", () => {
  it("authenticates by the token in the callback URL", () => {
    const { p } = provider(ACCEPTED);
    const fields = { id: "x", from: "+234", text: "LIST" };
    expect(p.authenticate({ url: `/v1/sms/inbound/africastalking?token=${"t".repeat(24)}`, headers: {}, fields })).toBe(
      true,
    );
    expect(p.authenticate({ url: "/v1/sms/inbound/africastalking?token=wrong", headers: {}, fields })).toBe(false);
    expect(p.authenticate({ url: "/v1/sms/inbound/africastalking", headers: {}, fields })).toBe(false);
  });

  it("parses id, from and text", () => {
    const { p } = provider(ACCEPTED);
    expect(p.parse({ id: "ATid", from: "+2348031234567", text: "no 3", to: "12345", date: "2026-12-01" })).toEqual({
      messageId: "ATid",
      from: "+2348031234567",
      text: "no 3",
    });
    expect(p.parse({ from: "+234", text: "x" })).toBeNull();
  });

  it("sends the reply through the messaging API", async () => {
    const { p, fetch, onSendError } = provider(ACCEPTED);
    expect(await p.respond("+2348031234567", "Co-op balance: 10 XLM.")).toEqual({ contentType: "text/plain", body: "" });
    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("https://api.africastalking.com/version1/messaging");
    expect((init.headers as Record<string, string>).apiKey).toBe("key-123");
    expect(Object.fromEntries(new URLSearchParams(init.body as string))).toEqual({
      username: "coop",
      to: "+2348031234567",
      message: "Co-op balance: 10 XLM.",
      from: "COOPQ",
    });
    expect(onSendError).not.toHaveBeenCalled();
  });

  it("sends nothing when there is no reply", async () => {
    const { p, fetch } = provider(ACCEPTED);
    await p.respond("+234", null);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a refused or failed send without the number or text", async () => {
    vi.useFakeTimers();
    const refused = provider(REJECTED);
    await refused.p.respond("+2348031234567", "hello");
    expect(refused.fetch).toHaveBeenCalledTimes(1);
    expect(refused.onSendError).toHaveBeenCalledWith("not accepted: UserInBlacklist");

    const down = provider({}, 500);
    const pending = down.p.respond("+2348031234567", "hello");
    await vi.advanceTimersByTimeAsync(2_000);
    await pending;
    expect(down.fetch).toHaveBeenCalledTimes(2);
    expect(down.onSendError).toHaveBeenCalledTimes(1);
    expect(down.onSendError).toHaveBeenCalledWith("HTTP 500");
    expect(JSON.stringify(down.onSendError.mock.calls)).not.toContain("2348031234567");
  });

  it("retries once after 2 seconds on 503 then 201 and reports nothing", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ACCEPTED), { status: 201 }));
    const { p, onSendError } = providerWithFetch(fetchMock);

    const pending = p.respond("+2348031234567", "Vote recorded");
    await vi.advanceTimersByTimeAsync(2_000);
    await pending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onSendError).not.toHaveBeenCalled();
  });

  it("retries once on network error and reports once if both attempts fail", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    const { p, onSendError } = providerWithFetch(fetchMock);

    const pending = p.respond("+2348031234567", "Vote recorded");
    await vi.advanceTimersByTimeAsync(2_000);
    await pending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onSendError).toHaveBeenCalledTimes(1);
    expect(onSendError).toHaveBeenCalledWith("request failed: TimeoutError");
    expect(JSON.stringify(onSendError.mock.calls)).not.toContain("2348031234567");
  });

  it("does not retry HTTP 400 responses", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response("{}", { status: 400 }));
    const { p, onSendError } = providerWithFetch(fetchMock);

    await p.respond("+2348031234567", "Vote recorded");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onSendError).toHaveBeenCalledTimes(1);
    expect(onSendError).toHaveBeenCalledWith("HTTP 400");
  });

  it("uses the sandbox host for the sandbox username", () => {
    expect(messagingUrl("sandbox")).toBe("https://api.sandbox.africastalking.com/version1/messaging");
  });
});
