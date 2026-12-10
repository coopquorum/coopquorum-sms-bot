import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDb } from "../test/db.js";
import type { Db } from "./db.js";
import { castVote, settleSubmitted } from "./relay-votes.js";
import { type Treasury, TreasuryError } from "./treasury.js";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});
afterAll(() => db.close());

let n = 0;
let member: string;
beforeEach(() => {
  member = `GMEMBER${++n}`;
});

/** A treasury that accepts any vote whose nonce is above the chain's last one. */
function fakeTreasury(chainNonce = 0n) {
  let last = chainNonce;
  const voteByRelay = vi.fn(async (_m: string, _id: bigint, _s: boolean, nonce: bigint) => {
    if (nonce <= last) throw new TreasuryError("Contract error 10", 10);
    last = nonce;
    return `tx${nonce}`;
  });
  const smsNonce = vi.fn(async () => last);
  return { voteByRelay, smsNonce } as unknown as Treasury & {
    voteByRelay: typeof voteByRelay;
    smsNonce: typeof smsNonce;
  };
}

async function row(proposalId: bigint) {
  const { rows } = await db.query<{ status: string; nonce: string; tx_hash: string | null }>(
    "SELECT status, nonce::text, tx_hash FROM relay_votes WHERE member = $1 AND proposal_id = $2",
    [member, proposalId.toString()],
  );
  return rows[0];
}

describe("castVote", () => {
  it("uses the next nonce after the chain's and records the transaction", async () => {
    const t = fakeTreasury(4n);
    expect(await castVote(db, t, member, 1n, true)).toEqual({ status: "recorded", txHash: "tx5" });
    expect(t.voteByRelay).toHaveBeenCalledWith(member, 1n, true, 5n);
    expect(await row(1n)).toEqual({ status: "confirmed", nonce: "5", tx_hash: "tx5" });
  });

  it("goes past the database's nonce when the chain is behind it", async () => {
    await db.query("INSERT INTO member_nonces (member, last_nonce) VALUES ($1, 9)", [member]);
    const t = fakeTreasury(2n);
    await castVote(db, t, member, 1n, false);
    expect(t.voteByRelay).toHaveBeenCalledWith(member, 1n, false, 10n);
  });

  it("answers a repeat vote from the database without touching the chain", async () => {
    const t = fakeTreasury();
    await castVote(db, t, member, 2n, true);
    t.voteByRelay.mockClear();
    t.smsNonce.mockClear();
    expect(await castVote(db, t, member, 2n, false)).toEqual({ status: "already_voted" });
    expect(t.voteByRelay).not.toHaveBeenCalled();
    expect(t.smsNonce).not.toHaveBeenCalled();
  });

  it("records a refusal with its contract code, and lets the member try again", async () => {
    const t = fakeTreasury();
    t.voteByRelay.mockRejectedValueOnce(new TreasuryError("Contract error 6", 6));
    expect(await castVote(db, t, member, 3n, true)).toMatchObject({ status: "failed", contractCode: 6 });
    expect((await row(3n))?.status).toBe("failed");
    expect(await castVote(db, t, member, 3n, true)).toMatchObject({ status: "recorded" });
  });

  it("keeps a sent vote with an unknown result as submitted, which blocks a second send", async () => {
    const t = fakeTreasury();
    t.voteByRelay.mockRejectedValueOnce(new TreasuryError("no result yet", undefined, "txPending"));
    expect(await castVote(db, t, member, 4n, true)).toEqual({ status: "pending", txHash: "txPending" });
    expect(await row(4n)).toMatchObject({ status: "submitted", tx_hash: "txPending" });
    expect(await castVote(db, t, member, 4n, true)).toEqual({ status: "already_voted" });
  });

  it("never reuses a nonce, even when two votes from one member arrive together", async () => {
    const t = fakeTreasury();
    const results = await Promise.all([5n, 6n, 7n].map((id) => castVote(db, t, member, id, true)));
    expect(results.map((r) => r.status)).toEqual(["recorded", "recorded", "recorded"]);
    const nonces = t.voteByRelay.mock.calls.map((c) => c[3]);
    expect(new Set(nonces).size).toBe(3);
  });
});

describe("settleSubmitted", () => {
  beforeEach(async () => {
    await db.query("DELETE FROM relay_votes");
  });

  async function insertSubmitted(proposalId: bigint, txHash: string, ageSeconds: number) {
    await db.query(
      `INSERT INTO relay_votes (member, proposal_id, support, nonce, tx_hash, status, created_at)
       VALUES ($1, $2, true, 1, $3, 'submitted', now() - ($4::int * interval '1 second'))`,
      [member, proposalId.toString(), txHash, ageSeconds],
    );
  }

  it("settles successful transactions to confirmed and logs proposal and outcome", async () => {
    await insertSubmitted(101n, "txOk", 120);
    const transactionStatus = vi.fn(async () => ({ status: "success" as const }));
    const log = { info: vi.fn(), warn: vi.fn() };

    const settled = await settleSubmitted(db, { transactionStatus }, { log });
    expect(settled).toEqual([{ proposalId: 101n, outcome: "confirmed" }]);
    expect((await row(101n))?.status).toBe("confirmed");
    expect(log.info).toHaveBeenCalledWith(
      { proposalId: "101", outcome: "confirmed" },
      "settled submitted relay vote",
    );
  });

  it("settles contract failures to failed with contractCode and lets member vote again", async () => {
    await insertSubmitted(102n, "txFail", 120);
    const transactionStatus = vi.fn(async () => ({ status: "failed" as const, contractCode: 6 }));
    const log = { info: vi.fn(), warn: vi.fn() };

    const settled = await settleSubmitted(db, { transactionStatus }, { log });
    expect(settled).toEqual([{ proposalId: 102n, outcome: "failed", contractCode: 6 }]);
    expect((await row(102n))?.status).toBe("failed");
    expect(log.info).toHaveBeenCalledWith(
      { proposalId: "102", outcome: "failed", contractCode: 6 },
      "settled submitted relay vote",
    );

    // Member can vote again by SMS using existing claim rules
    const t = fakeTreasury();
    expect(await castVote(db, t, member, 102n, true)).toMatchObject({ status: "recorded" });
  });

  it("leaves still-pending transactions untouched within retention window and skips rows younger than 1 minute", async () => {
    await insertSubmitted(103n, "txYoung", 15);
    await insertSubmitted(104n, "txPending", 120);
    const transactionStatus = vi.fn(async () => ({ status: "not_found" as const }));

    const settled = await settleSubmitted(db, { transactionStatus });
    expect(settled).toEqual([]);
    expect(transactionStatus).toHaveBeenCalledTimes(1);
    expect(transactionStatus).toHaveBeenCalledWith("txPending");
    expect((await row(103n))?.status).toBe("submitted");
    expect((await row(104n))?.status).toBe("submitted");
  });

  it("settles not-found transactions past the retention window as failed (expired)", async () => {
    await insertSubmitted(105n, "txExpired", 25 * 3600);
    const transactionStatus = vi.fn(async () => ({ status: "not_found" as const }));
    const log = { info: vi.fn(), warn: vi.fn() };

    const settled = await settleSubmitted(db, { transactionStatus }, { log });
    expect(settled).toEqual([{ proposalId: 105n, outcome: "expired" }]);
    expect((await row(105n))?.status).toBe("failed");
    expect(log.info).toHaveBeenCalledWith(
      { proposalId: "105", outcome: "expired" },
      "settled submitted relay vote",
    );
  });

  it("leaves rows untouched on RPC errors so they are retried next round", async () => {
    await insertSubmitted(106n, "txRpcErr", 120);
    const transactionStatus = vi.fn(async () => {
      throw new TreasuryError("Can't reach the network");
    });
    const log = { info: vi.fn(), warn: vi.fn() };

    const settled = await settleSubmitted(db, { transactionStatus }, { log });
    expect(settled).toEqual([]);
    expect((await row(106n))?.status).toBe("submitted");
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});
