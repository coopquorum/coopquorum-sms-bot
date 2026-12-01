import { describe, expect, it, vi } from "vitest";
import { smsProvider } from "./wire.js";

const base = {
  SMS_WEBHOOK_SECRET: "s".repeat(20),
  PUBLIC_URL: "https://sms.example.org",
  SMS_PROVIDER_API_KEY: "key",
  SMS_PROVIDER_USERNAME: "sandbox",
  SMS_PROVIDER_SENDER: undefined,
} as const;

describe("smsProvider", () => {
  it("builds the configured provider", () => {
    const log = { warn: vi.fn() };
    expect(smsProvider({ ...base, SMS_PROVIDER: "twilio" }, log).name).toBe("twilio");
    expect(smsProvider({ ...base, SMS_PROVIDER: "africastalking" }, log).name).toBe("africastalking");
  });
});
