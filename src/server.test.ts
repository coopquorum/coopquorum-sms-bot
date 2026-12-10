import { Writable } from "node:stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { testDb } from "../test/db.js";
import type { Db } from "./db.js";
import { descriptionHash } from "./descriptions.js";
import { twilioProvider, twilioSignature } from "./providers/twilio.js";
import { phoneHash } from "./phone.js";
import { buildApp } from "./server.js";

const config = {
  PHONE_HASH_PEPPER: "ab".repeat(32),
  DEFAULT_COUNTRY_CODE: "234",
  ONBOARDING_TOKEN: "o".repeat(40),
  WEB_ORIGIN: "https://app.example.org",
};
const auth = { authorization: `Bearer ${config.ONBOARDING_TOKEN}` };

let app: FastifyInstance;
let db: Db;

beforeAll(async () => {
  db = await testDb();
});
afterAll(() => db.close());

beforeEach(async () => {
  app = await buildApp(config, { db });
});

afterEach(async () => {
  await app.close();
});

describe("GET /healthz", () => {
  it("returns ok with null relay_xlm when no treasury is configured", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", relay_xlm: null });
  });

  it("returns ok with formatted relay_xlm when balance meets RELAY_MIN_XLM", async () => {
    const relayBalance = vi.fn(async () => 125_000_000n);
    const healthApp = await buildApp({ ...config, RELAY_MIN_XLM: 5 }, { db, treasury: { relayBalance } });
    try {
      const res = await healthApp.inject({ method: "GET", url: "/healthz" });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: "ok", relay_xlm: "12.5" });
    } finally {
      await healthApp.close();
    }
  });

  it("returns 503 relay_low when relay balance is below RELAY_MIN_XLM", async () => {
    const relayBalance = vi.fn(async () => 25_000_000n);
    const healthApp = await buildApp({ ...config, RELAY_MIN_XLM: 5 }, { db, treasury: { relayBalance } });
    try {
      const res = await healthApp.inject({ method: "GET", url: "/healthz" });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ status: "relay_low", relay_xlm: "2.5" });
    } finally {
      await healthApp.close();
    }
  });

  it("returns 200 with relay_xlm null on RPC failure without failing health check", async () => {
    const relayBalance = vi.fn(async () => {
      throw new Error("RPC timeout");
    });
    const healthApp = await buildApp({ ...config, RELAY_MIN_XLM: 5 }, { db, treasury: { relayBalance } });
    try {
      const res = await healthApp.inject({ method: "GET", url: "/healthz" });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: "ok", relay_xlm: null });
    } finally {
      await healthApp.close();
    }
  });

  it("caches relay balance for one minute so two checks within a minute read once", async () => {
    let clock = 1_000_000;
    const relayBalance = vi.fn(async () => 125_000_000n);
    const healthApp = await buildApp(
      { ...config, RELAY_MIN_XLM: 5 },
      { db, treasury: { relayBalance }, now: () => clock },
    );
    try {
      const first = await healthApp.inject({ method: "GET", url: "/healthz" });
      expect(first.statusCode).toBe(200);
      clock += 30_000;
      const second = await healthApp.inject({ method: "GET", url: "/healthz" });
      expect(second.statusCode).toBe(200);
      expect(relayBalance).toHaveBeenCalledTimes(1);

      clock += 31_000;
      const third = await healthApp.inject({ method: "GET", url: "/healthz" });
      expect(third.statusCode).toBe(200);
      expect(relayBalance).toHaveBeenCalledTimes(2);
    } finally {
      await healthApp.close();
    }
  });
});

describe("POST /v1/phone-hash", () => {
  it("returns the HMAC hash and last four digits", async () => {
    const res = await app.inject({ method: "POST", url: "/v1/phone-hash", headers: auth, payload: { phone: "0803 123 4567" } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      phone_hash: phoneHash("+2348031234567", config.PHONE_HASH_PEPPER).toString("hex"),
      last4: "4567",
    });
  });

  it.each([
    ["no header", {}],
    ["wrong token", { authorization: `Bearer ${"x".repeat(40)}` }],
    ["wrong scheme", { authorization: `Basic ${config.ONBOARDING_TOKEN}` }],
    ["shorter token", { authorization: "Bearer ooo" }],
  ])("rejects %s with UNAUTHORIZED", async (_name, headers) => {
    const res = await app.inject({ method: "POST", url: "/v1/phone-hash", headers, payload: { phone: "+2348031234567" } });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHORIZED");
  });

  it("rejects an invalid number with INVALID_PHONE", async () => {
    const res = await app.inject({ method: "POST", url: "/v1/phone-hash", headers: auth, payload: { phone: "12ab" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("INVALID_PHONE");
  });

  it.each([
    ["missing phone", {}],
    ["extra field", { phone: "+2348031234567", name: "Ada" }],
    ["wrong type", { phone: 2348031234567 }],
  ])("rejects %s with VALIDATION_FAILED", async (_name, payload) => {
    const res = await app.inject({ method: "POST", url: "/v1/phone-hash", headers: auth, payload });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_FAILED");
  });

  it("rate limits at 30 requests a minute", async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) {
      const res = await app.inject({ method: "POST", url: "/v1/phone-hash", headers: auth, payload: { phone: "+2348031234567" } });
      last = res.statusCode;
      if (i < 30) expect(res.statusCode).toBe(200);
    }
    expect(last).toBe(429);
  });
});

describe("unknown routes", () => {
  it("return NOT_FOUND", async () => {
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });
});

describe("/descriptions/:hash", () => {
  const d = { title: "Hire a truck", body: "For the harvest, two days." };
  const hash = descriptionHash(d);

  it("stores a description (201), accepts it again (200) and serves it", async () => {
    const put = () => app.inject({ method: "PUT", url: `/descriptions/${hash}`, payload: d });
    expect((await put()).statusCode).toBe(201);
    const again = await put();
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ hash });

    const got = await app.inject({ method: "GET", url: `/descriptions/${hash}` });
    expect(got.statusCode).toBe(200);
    expect(got.json()).toEqual(d);
    expect(got.headers["cache-control"]).toContain("immutable");
  });

  it("rejects text that does not hash to the address", async () => {
    const res = await app.inject({ method: "PUT", url: `/descriptions/${"0".repeat(64)}`, payload: d });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("HASH_MISMATCH");
  });

  it.each([
    ["an empty title", { title: "", body: "b" }],
    ["a 121-character title", { title: "t".repeat(121), body: "b" }],
    ["a missing body", { title: "t" }],
    ["an extra field", { title: "t", body: "b", photo: "x" }],
    ["a number for the title", { title: 5, body: "b" }],
  ])("rejects %s", async (_name, payload) => {
    const res = await app.inject({ method: "PUT", url: `/descriptions/${hash}`, payload });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_FAILED");
  });

  it("rejects a malformed hash and returns 404 for an unknown one", async () => {
    expect((await app.inject({ method: "GET", url: "/descriptions/ABC" })).json().error.code).toBe(
      "VALIDATION_FAILED",
    );
    const missing = await app.inject({ method: "GET", url: `/descriptions/${"f".repeat(64)}` });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("NOT_FOUND");
  });
});

describe("client errors", () => {
  it("answers malformed JSON with 400 VALIDATION_FAILED, not 500", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/phone-hash",
      headers: { "content-type": "application/json", ...auth },
      payload: "{not json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_FAILED");
  });
});

describe("CORS", () => {
  const web = { origin: "https://app.example.org" };
  const preflight = (url: string, origin: string) =>
    app.inject({
      method: "OPTIONS",
      url,
      headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "authorization" },
    });

  it("answers the web app's preflight for phone hashing and descriptions", async () => {
    const res = await preflight("/v1/phone-hash", web.origin);
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(web.origin);
    expect(res.headers["access-control-allow-methods"]).toBe("POST");
    expect(res.headers["access-control-allow-headers"]).toBe("authorization, content-type");
    const d = await preflight(`/descriptions/${"a".repeat(64)}`, web.origin);
    expect(d.headers["access-control-allow-methods"]).toBe("GET, PUT");
  });

  it("allows the web origin on actual requests", async () => {
    const res = await app.inject({ method: "GET", url: `/descriptions/${"a".repeat(64)}`, headers: web });
    expect(res.headers["access-control-allow-origin"]).toBe(web.origin);
    expect(res.headers.vary).toBe("Origin");
  });

  it("sends no CORS headers to other origins", async () => {
    const res = await preflight("/v1/phone-hash", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    const get = await app.inject({
      method: "GET",
      url: `/descriptions/${"a".repeat(64)}`,
      headers: { origin: "https://evil.example" },
    });
    expect(get.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("never sends CORS headers on /healthz", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz", headers: web });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect((await preflight("/healthz", web.origin)).statusCode).toBe(404);
  });
});

describe("POST /v1/sms/inbound/:provider", () => {
  const token = "twilio-auth-token";
  const url = "/v1/sms/inbound/twilio";
  const fields = { MessageSid: "SM9", From: "+2348031234567", Body: "BALANCE" };
  const form = new URLSearchParams(fields).toString();
  const signature = twilioSignature(token, `https://sms.example.org${url}`, fields);
  const handle = vi.fn(async () => "Co-op balance: 3,450 XLM.");
  let smsApp: FastifyInstance;

  beforeEach(async () => {
    handle.mockClear();
    smsApp = await buildApp(config, { db, sms: { provider: twilioProvider(token, "https://sms.example.org"), handle } });
  });
  afterEach(() => smsApp.close());

  const post = (headers: Record<string, string>, payload = form, path = url) =>
    smsApp.inject({
      method: "POST",
      url: path,
      headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
      payload,
    });

  it("handles a signed message and replies with TwiML", async () => {
    const res = await post({ "x-twilio-signature": signature });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/xml/);
    expect(res.body).toContain("<Message>Co-op balance: 3,450 XLM.</Message>");
    expect(handle).toHaveBeenCalledWith("twilio", { messageId: "SM9", from: "+2348031234567", text: "BALANCE" });
  });

  it("rejects a bad signature with 401 and never handles the message", async () => {
    const res = await post({ "x-twilio-signature": "AAAA" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHORIZED");
    expect(handle).not.toHaveBeenCalled();
  });

  it("answers 404 UNKNOWN_PROVIDER for another provider", async () => {
    const res = await post({ "x-twilio-signature": signature }, form, "/v1/sms/inbound/africastalking");
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("UNKNOWN_PROVIDER");
  });

  it("refuses a signed request without the message fields", async () => {
    const partial = { From: "+2348031234567" };
    const res = await post(
      { "x-twilio-signature": twilioSignature(token, `https://sms.example.org${url}`, partial) },
      new URLSearchParams(partial).toString(),
    );
    expect(res.statusCode).toBe(400);
  });

  it("accepts forms only on the webhook", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/phone-hash",
      headers: { "content-type": "application/x-www-form-urlencoded", ...auth },
      payload: "phone=%2B2348031234567",
    });
    expect(res.statusCode).toBe(415);
  });

  it("never logs the query string or the body", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const logged = await buildApp(
      config,
      { db, sms: { provider: twilioProvider(token, "https://sms.example.org"), handle } },
      { logger: { level: "info", stream } },
    );
    await logged.inject({
      method: "POST",
      url: `${url}?token=secret-in-query`,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: form,
    });
    await logged.close();
    const all = lines.join("");
    expect(all).toContain("/v1/sms/inbound/twilio");
    expect(all).not.toContain("secret-in-query");
    expect(all).not.toContain("2348031234567");
  });
});
