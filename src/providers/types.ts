// What the webhook route needs from an SMS provider (docs/API.md,
// "/v1/sms/inbound/:provider").

export interface InboundRequest {
  /** The path and query string as received, e.g. `/v1/sms/inbound/twilio`. */
  url: string;
  headers: Record<string, string | string[] | undefined>;
  /** The parsed form fields. */
  fields: Record<string, string>;
}

export interface InboundSms {
  messageId: string;
  /** The sender's number as the provider gives it; used in memory only. */
  from: string;
  text: string;
}

export interface WebhookResponse {
  contentType: string;
  body: string;
}

export interface SmsProvider {
  readonly name: "twilio" | "africastalking";
  /** True when the request really comes from the provider. Checked before anything is parsed. */
  authenticate(request: InboundRequest): boolean;
  /** The message, or null when required fields are missing. */
  parse(fields: Record<string, string>): InboundSms | null;
  /** Sends `reply` to `to` (or nothing when null) and returns the webhook's HTTP response. */
  respond(to: string, reply: string | null): Promise<WebhookResponse>;
}
