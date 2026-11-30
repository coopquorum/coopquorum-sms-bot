// Phone normalization and hashing, exactly as "Phone hash" in docs/API.md.
// The raw number never leaves this process: callers hash it and drop it.
import { createHmac } from "node:crypto";

export class InvalidPhoneError extends Error {
  readonly code = "INVALID_PHONE";
}

const HASH_PREFIX = "coopquorum:v1:";

/**
 * Normalizes user or provider input to E.164 (`+` and 8–15 digits).
 * Accepts `+234 803 123 4567`, `00234...`, and local `0803...` (using
 * `defaultCountryCode`). Rejects letters and anything outside E.164 length.
 */
export function normalizePhone(input: string, defaultCountryCode: string): string {
  const compact = input.trim().replace(/[\s().-]/g, "");
  let digits: string;
  if (compact.startsWith("+")) {
    digits = compact.slice(1);
  } else if (compact.startsWith("00")) {
    digits = compact.slice(2);
  } else if (compact.startsWith("0")) {
    digits = defaultCountryCode + compact.slice(1);
  } else {
    digits = compact;
  }
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    throw new InvalidPhoneError("Enter the phone number in international form, for example +234 803 123 4567.");
  }
  return `+${digits}`;
}

/** HMAC-SHA256(pepper, "coopquorum:v1:" + e164) as 32 bytes. */
export function phoneHash(e164: string, pepperHex: string): Buffer {
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) {
    throw new InvalidPhoneError("phoneHash expects an E.164 number; call normalizePhone first.");
  }
  return createHmac("sha256", Buffer.from(pepperHex, "hex"))
    .update(HASH_PREFIX + e164, "utf8")
    .digest();
}

/** The last four digits, for the committee to read back out loud. */
export function lastFour(e164: string): string {
  return e164.slice(-4);
}
