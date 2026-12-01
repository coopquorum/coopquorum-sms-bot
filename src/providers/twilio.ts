// Twilio Programmable Messaging webhooks. Requests are signed: X-Twilio-Signature
// is base64 HMAC-SHA1 (key: the auth token) of the full URL followed by every
// POST field name and value, sorted by name. Replies are TwiML in the response.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { InboundRequest, SmsProvider } from "./types.js";

export function twilioSignature(authToken: string, url: string, fields: Record<string, string>): string {
  const data = Object.keys(fields)
    .sort()
    .reduce((acc, key) => acc + key + fields[key], url);
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
}

export function twiml(reply: string | null): string {
  const inner = reply === null ? "" : `<Message>${escapeXml(reply)}</Message>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
}

export function twilioProvider(authToken: string, publicUrl: string): SmsProvider {
  return {
    name: "twilio",
    authenticate(request: InboundRequest) {
      const header = request.headers["x-twilio-signature"];
      if (typeof header !== "string") return false;
      const expected = Buffer.from(twilioSignature(authToken, publicUrl + request.url, request.fields));
      const given = Buffer.from(header);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
    parse(fields) {
      const { MessageSid: messageId, From: from, Body: text } = fields;
      if (!messageId || !from || text === undefined) return null;
      return { messageId, from, text };
    },
    async respond(_to, reply) {
      return { contentType: "text/xml", body: twiml(reply) };
    },
  };
}
