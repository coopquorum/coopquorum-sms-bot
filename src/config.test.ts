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
};

describe("loadConfig", () => {
  it("accepts a valid environment and applies defaults", () => {
    const config = loadConfig(validEnv);
    expect(config.PORT).toBe(8080);
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.ASSET_CODE).toBe("XLM");
    expect(config.ASSET_DECIMALS).toBe(7);
    expect(config.TREASURY_ID).toBeUndefined();
  });

  it("treats an empty TREASURY_ID as unset", () => {
    expect(loadConfig({ ...validEnv, TREASURY_ID: "" }).TREASURY_ID).toBeUndefined();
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
