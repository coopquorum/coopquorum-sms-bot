import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../test/db.js";
import { type Db, isUniqueViolation } from "./db.js";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});
afterAll(() => db.close());

describe("database", () => {
  it("has the migrated tables", async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = current_schema() ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual(["descriptions", "inbound_messages", "member_nonces", "relay_votes"]);
  });

  it("commits a transaction that resolves and rolls back one that throws", async () => {
    await db.transaction((tx) => tx.query("INSERT INTO member_nonces (member, last_nonce) VALUES ('GA', 1)"));
    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO member_nonces (member, last_nonce) VALUES ('GB', 1)");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const { rows } = await db.query<{ member: string }>("SELECT member FROM member_nonces ORDER BY member");
    expect(rows.map((r) => r.member)).toEqual(["GA"]);
  });

  it("reports unique violations by their Postgres code", async () => {
    const error = await db
      .query("INSERT INTO member_nonces (member, last_nonce) VALUES ('GA', 2)")
      .then(() => null, (e: unknown) => e);
    expect(isUniqueViolation(error)).toBe(true);
    expect(isUniqueViolation(new Error("x"))).toBe(false);
  });
});
