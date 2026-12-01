import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../test/db.js";
import type { Db } from "./db.js";
import { descriptionHash, findDescription, isDescriptionHash, lengthsValid, saveDescription } from "./descriptions.js";

// The same vector the web app's mock uses (coopquorum-web lib/mock-treasury.ts),
// so the two repos agree on the hash byte for byte.
const SEED = {
  title: "Pay Kano Seeds for maize seed",
  body: "400 XLM for 20 bags of certified maize seed, delivered before planting.",
};
const SEED_HASH = "8b3aaac3428b8ff1291a5d73e5bdb0cf33e367de05e5ffdacd9331a61fc378cf";

describe("descriptionHash", () => {
  it("matches the web app's hash", () => {
    expect(descriptionHash(SEED)).toBe(SEED_HASH);
  });

  it("does not depend on key order and changes with any character", () => {
    expect(descriptionHash({ body: SEED.body, title: SEED.title })).toBe(SEED_HASH);
    expect(descriptionHash({ ...SEED, title: `${SEED.title} ` })).not.toBe(SEED_HASH);
  });

  it("recognises only lowercase hex sha256", () => {
    expect(isDescriptionHash(SEED_HASH)).toBe(true);
    expect(isDescriptionHash(SEED_HASH.toUpperCase())).toBe(false);
    expect(isDescriptionHash(SEED_HASH.slice(1))).toBe(false);
  });
});

describe("lengthsValid", () => {
  it.each([
    [{ title: "t", body: "b" }, true],
    [{ title: "", body: "b" }, false],
    [{ title: "t".repeat(120), body: "b" }, true],
    [{ title: "t".repeat(121), body: "b" }, false],
    [{ title: "🌽".repeat(120), body: "b" }, true],
    [{ title: "t", body: "b".repeat(20_001) }, false],
  ])("%#", (d, ok) => {
    expect(lengthsValid(d)).toBe(ok);
  });
});

describe("store", () => {
  let db: Db;
  beforeAll(async () => {
    db = await testDb();
  });
  afterAll(() => db.close());

  it("stores once, finds by hash, and returns null for unknown hashes", async () => {
    expect(await saveDescription(db, SEED_HASH, SEED)).toBe("created");
    expect(await saveDescription(db, SEED_HASH, SEED)).toBe("exists");
    expect(await findDescription(db, SEED_HASH)).toEqual(SEED);
    expect(await findDescription(db, "f".repeat(64))).toBeNull();
  });

  it("keeps emoji titles of 120 code points (the database counts them the same way)", async () => {
    const d = { title: "🌽".repeat(120), body: "maize" };
    await saveDescription(db, descriptionHash(d), d);
    expect(await findDescription(db, descriptionHash(d))).toEqual(d);
  });
});
