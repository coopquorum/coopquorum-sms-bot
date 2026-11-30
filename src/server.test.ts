import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { phoneHash } from "./phone.js";
import { buildApp } from "./server.js";

const config = {
  PHONE_HASH_PEPPER: "ab".repeat(32),
  DEFAULT_COUNTRY_CODE: "234",
  ONBOARDING_TOKEN: "o".repeat(40),
};
const auth = { authorization: `Bearer ${config.ONBOARDING_TOKEN}` };

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildApp(config);
});

afterEach(async () => {
  await app.close();
});

describe("GET /healthz", () => {
  it("returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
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
