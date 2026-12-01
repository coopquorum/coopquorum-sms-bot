import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../test/db.js";
import type { Db } from "./db.js";
import { commandLabel, finishInbound, messagesInLastHour, recordInbound } from "./inbound.js";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});
afterAll(() => db.close());

const phone = Buffer.alloc(32, 9);
const msg = (id: string, phoneHash = phone) => ({
  provider: "twilio",
  providerMessageId: id,
  phoneHash,
  command: "BALANCE",
});

describe("inbound messages", () => {
  it("records a delivery once and ignores the same provider message id again", async () => {
    const id = await recordInbound(db, msg("SM1"));
    expect(id).toMatch(/^\d+$/);
    expect(await recordInbound(db, msg("SM1"))).toBeNull();
    // The same id from another provider is a different message.
    expect(await recordInbound(db, { ...msg("SM1"), provider: "africastalking" })).not.toBeNull();
  });

  it("counts the last hour per phone hash, ignoring older messages and other phones", async () => {
    const other = Buffer.alloc(32, 8);
    await recordInbound(db, msg("SM2", other));
    const old = await recordInbound(db, msg("SM3", other));
    await db.query("UPDATE inbound_messages SET received_at = now() - interval '61 minutes' WHERE id = $1::bigint", [
      old,
    ]);
    expect(await messagesInLastHour(db, other)).toBe(1);
  });

  it("stores the outcome and an error code", async () => {
    const id = (await recordInbound(db, msg("SM4")))!;
    await finishInbound(db, id, "failed", "VOTE_FAILED:7");
    const { rows } = await db.query<{ status: string; error_code: string }>(
      "SELECT status, error_code FROM inbound_messages WHERE id = $1::bigint",
      [id],
    );
    expect(rows[0]).toEqual({ status: "failed", error_code: "VOTE_FAILED:7" });
  });

  it("never stores anything but a 32-byte hash as the phone", async () => {
    await expect(recordInbound(db, msg("SM5", Buffer.from("+2348031234567")))).rejects.toThrow();
  });

  it("labels commands for the audit trail", () => {
    expect(commandLabel({ kind: "vote", support: false, proposalId: 12n })).toBe("NO 12");
    expect(commandLabel({ kind: "list" })).toBe("LIST");
  });
});
