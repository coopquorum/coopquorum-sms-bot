// Africa's Talking SMS. Its webhooks are not signed, so the callback URL
// carries a token (`?token=`), compared in constant time; the route never
// logs query strings. Replies go out through its messaging API.
import { timingSafeEqual } from "node:crypto";
import type { InboundRequest, SmsProvider } from "./types.js";

export interface AfricasTalkingOptions {
  username: string;
  apiKey: string;
  /** Sender id or short code; the account default when unset. */
  sender: string | undefined;
  webhookToken: string;
  fetch?: typeof fetch;
  /** Called when a reply could not be sent. Never given the number or the text. */
  onSendError?: (reason: string) => void;
}

export function messagingUrl(username: string): string {
  const host = username === "sandbox" ? "api.sandbox.africastalking.com" : "api.africastalking.com";
  return `https://${host}/version1/messaging`;
}

/** Recipient status codes that mean the message was accepted (100 processed, 101 sent, 102 queued). */
const ACCEPTED = new Set([100, 101, 102]);

export function africasTalkingProvider(options: AfricasTalkingOptions): SmsProvider {
  const fetchImpl = options.fetch ?? fetch;
  const expected = Buffer.from(options.webhookToken);

  async function send(to: string, message: string): Promise<void> {
    const form = new URLSearchParams({ username: options.username, to, message });
    if (options.sender) form.set("from", options.sender);
    let res: Response;
    try {
      res = await fetchImpl(messagingUrl(options.username), {
        method: "POST",
        headers: {
          apiKey: options.apiKey,
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      options.onSendError?.(`request failed: ${e instanceof Error ? e.name : "error"}`);
      return;
    }
    if (!res.ok) {
      options.onSendError?.(`HTTP ${res.status}`);
      return;
    }
    const body = (await res.json().catch(() => null)) as {
      SMSMessageData?: { Recipients?: { statusCode?: number; status?: string }[] };
    } | null;
    const recipient = body?.SMSMessageData?.Recipients?.[0];
    if (!recipient || !ACCEPTED.has(recipient.statusCode ?? -1)) {
      options.onSendError?.(`not accepted: ${recipient?.status ?? "no recipient in response"}`);
    }
  }

  return {
    name: "africastalking",
    authenticate(request: InboundRequest) {
      const query = request.url.includes("?") ? request.url.slice(request.url.indexOf("?") + 1) : "";
      const given = Buffer.from(new URLSearchParams(query).get("token") ?? "");
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
    parse(fields) {
      const { id: messageId, from, text } = fields;
      if (!messageId || !from || text === undefined) return null;
      return { messageId, from, text };
    },
    async respond(to, reply) {
      if (reply !== null) await send(to, reply);
      return { contentType: "text/plain", body: "" };
    },
  };
}
