import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { testDb } from "../test/db.js";
import type { Db } from "./db.js";
import { descriptionHash } from "./descriptions.js";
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
