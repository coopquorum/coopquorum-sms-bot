import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.js";

const validEnv = {
  STELLAR_NETWORK: "testnet",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  DATABASE_URL: "postgres://app:app@localhost:5432/app",
  PHONE_HASH_PEPPER: "ab".repeat(32),
  DEFAULT_COUNTRY_CODE: "234",
  ONBOARDING_TOKEN: "t".repeat(32),
  TREASURY_ID: "CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU",
  WEB_ORIGIN: "https://app.example.org",
  RELAY_SECRET_KEY: `S${"A".repeat(55)}`,
  SMS_PROVIDER: "twilio",
  SMS_WEBHOOK_SECRET: "w".repeat(32),
  PUBLIC_URL: "https://sms.example.org/",
};

describe("loadConfig", () => {
  it("accepts a valid environment and applies defaults", () => {
    const config = loadConfig(validEnv);
    expect(config.PORT).toBe(8080);
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.ASSET_CODE).toBe("XLM");
    expect(config.ASSET_DECIMALS).toBe(7);
    expect(config.PUBLIC_URL).toBe("https://sms.example.org");
    expect(config.SMS_PROVIDER_API_KEY).toBeUndefined();
  });

  it("requires API credentials for Africa's Talking", () => {
    const at = { ...validEnv, SMS_PROVIDER: "africastalking" };
    expect(() => loadConfig(at)).toThrow("SMS_PROVIDER_API_KEY");
    expect(() => loadConfig({ ...at, SMS_PROVIDER_API_KEY: "k", SMS_PROVIDER_USERNAME: "" })).toThrow(
      "SMS_PROVIDER_USERNAME",
    );
    expect(loadConfig({ ...at, SMS_PROVIDER_API_KEY: "k", SMS_PROVIDER_USERNAME: "sandbox" }).SMS_PROVIDER).toBe(
      "africastalking",
    );
  });

  it("normalizes WEB_ORIGIN to an origin", () => {
    expect(loadConfig({ ...validEnv, WEB_ORIGIN: "https://app.example.org/" }).WEB_ORIGIN).toBe(
      "https://app.example.org",
    );
  });

  it.each([
    ["STELLAR_NETWORK", "localnet"],
    ["STELLAR_RPC_URL", "ftp://example.com"],
    ["TREASURY_ID", "GABC"],
    ["DATABASE_URL", "mysql://x"],
    ["PORT", "0"],
    ["PHONE_HASH_PEPPER", "ab".repeat(31)],
    ["PHONE_HASH_PEPPER", "zz".repeat(32)],
    ["DEFAULT_COUNTRY_CODE", "+234"],
    ["ONBOARDING_TOKEN", "short"],
    ["TREASURY_ID", ""],
    ["WEB_ORIGIN", "https://app.example.org/onboarding"],
    ["WEB_ORIGIN", "*"],
    ["RELAY_SECRET_KEY", `G${"A".repeat(55)}`],
    ["SMS_PROVIDER", "nexmo"],
    ["SMS_WEBHOOK_SECRET", "short"],
    ["PUBLIC_URL", "sms.example.org"],
  ])("rejects a bad %s and names it", (key, value) => {
    expect(() => loadConfig({ ...validEnv, [key]: value })).toThrow(ConfigError);
    expect(() => loadConfig({ ...validEnv, [key]: value })).toThrow(key);
  });

  it("names a missing required variable", () => {
    const env: Record<string, string> = { ...validEnv };
    delete env.PHONE_HASH_PEPPER;
    expect(() => loadConfig(env)).toThrow("PHONE_HASH_PEPPER");
  });
});

describe("RELAY_MIN_XLM", () => {
  it("defaults to 5 and rejects negative values", () => {
    const base = {
      STELLAR_NETWORK: "testnet",
      STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
      STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
      TREASURY_ID: "CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU",
      DATABASE_URL: "postgres://user:pass@localhost:5432/db",
      PHONE_HASH_PEPPER: "ab".repeat(32),
      DEFAULT_COUNTRY_CODE: "234",
      ONBOARDING_TOKEN: "o".repeat(40),
      WEB_ORIGIN: "https://app.example.org",
      RELAY_SECRET_KEY: "S" + "A".repeat(55),
      SMS_PROVIDER: "twilio",
      SMS_WEBHOOK_SECRET: "s".repeat(20),
      PUBLIC_URL: "https://sms.example.org",
    };
    expect(loadConfig(base).RELAY_MIN_XLM).toBe(5);
    expect(loadConfig({ ...base, RELAY_MIN_XLM: "12.5" }).RELAY_MIN_XLM).toBe(12.5);
    expect(() => loadConfig({ ...base, RELAY_MIN_XLM: "-1" })).toThrow("RELAY_MIN_XLM");
  });
});
