import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InvalidPhoneError, lastFour, normalizePhone, phoneHash } from "./phone.js";

const PEPPER = "11".repeat(32);

describe("normalizePhone", () => {
  it.each([
    ["+234 803 123 4567", "+2348031234567"],
    ["+234-803-123-4567", "+2348031234567"],
    ["002348031234567", "+2348031234567"],
    ["08031234567", "+2348031234567"],
    ["(0803) 123 4567", "+2348031234567"],
    ["2348031234567", "+2348031234567"],
    ["+254712345678", "+254712345678"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizePhone(input, "234")).toBe(expected);
  });

  it.each(["", "abc", "+0123456789", "+12345", "+1234567890123456", "0803ABC4567", "++2348031234567"])(
    "rejects %j",
    (input) => {
      expect(() => normalizePhone(input, "234")).toThrow(InvalidPhoneError);
    },
  );
});

describe("phoneHash", () => {
  it("is HMAC-SHA256 of the prefixed E.164 number", () => {
    const expected = createHmac("sha256", Buffer.from(PEPPER, "hex"))
      .update("coopquorum:v1:+2348031234567")
      .digest("hex");
    expect(phoneHash("+2348031234567", PEPPER).toString("hex")).toBe(expected);
  });

  it("is 32 bytes and stable", () => {
    const a = phoneHash("+2348031234567", PEPPER);
    expect(a).toHaveLength(32);
    expect(phoneHash("+2348031234567", PEPPER).equals(a)).toBe(true);
  });

  it("differs by number and by pepper", () => {
    const a = phoneHash("+2348031234567", PEPPER);
    expect(phoneHash("+2348031234568", PEPPER).equals(a)).toBe(false);
    expect(phoneHash("+2348031234567", "22".repeat(32)).equals(a)).toBe(false);
  });

  it("refuses input that was not normalized", () => {
    expect(() => phoneHash("08031234567", PEPPER)).toThrow(InvalidPhoneError);
  });
});

describe("lastFour", () => {
  it("returns the last four digits", () => {
    expect(lastFour("+2348031234567")).toBe("4567");
  });
});
