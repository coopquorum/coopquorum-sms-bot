// Casting a member's vote as the relay (docs/API.md, "Vote flow" step 5).
//
// The nonce is max(chain, database) + 1, taken while holding a row lock on
// the member's nonce, and the lock is held until the vote is submitted, so
// two messages from one member can never use the same nonce. Nonces only
// need to increase, so a vote the contract refuses leaves a harmless gap.
import type { Db } from "./db.js";
import type { Log } from "./sms.js";
import { type Treasury, TreasuryError } from "./treasury.js";

export type VoteOutcome =
  | { status: "recorded"; txHash: string }
  | { status: "already_voted" }
  | { status: "pending"; txHash: string }
  | { status: "failed"; contractCode: number | undefined; message: string };

/** A pending row this old is treated as abandoned (the process died mid-vote) and may be retried. */
const STALE_PENDING = "10 minutes";

export async function castVote(
  db: Db,
  treasury: Treasury,
  member: string,
  proposalId: bigint,
  support: boolean,
): Promise<VoteOutcome> {
  const done = await db.query(
    `SELECT 1 FROM relay_votes
     WHERE member = $1 AND proposal_id = $2 AND status IN ('submitted', 'confirmed')`,
    [member, proposalId.toString()],
  );
  if (done.rows.length > 0) return { status: "already_voted" };

  return db.transaction<VoteOutcome>(async (tx) => {
    await tx.query("INSERT INTO member_nonces (member, last_nonce) VALUES ($1, 0) ON CONFLICT (member) DO NOTHING", [
      member,
    ]);
    const locked = await tx.query<{ last_nonce: string }>(
      "SELECT last_nonce::text FROM member_nonces WHERE member = $1 FOR UPDATE",
      [member],
    );
    const onChain = await treasury.smsNonce(member);
    const inDb = BigInt(locked.rows[0]!.last_nonce);
    const nonce = (onChain > inDb ? onChain : inDb) + 1n;
    await tx.query("UPDATE member_nonces SET last_nonce = $2 WHERE member = $1", [member, nonce.toString()]);

    // Claim the (member, proposal) row: new, or a failed or abandoned attempt.
    const claimed = await tx.query<{ id: string }>(
      `INSERT INTO relay_votes (member, proposal_id, support, nonce)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (member, proposal_id) DO UPDATE
         SET support = EXCLUDED.support, nonce = EXCLUDED.nonce, status = 'pending', tx_hash = NULL, created_at = now()
         WHERE relay_votes.status = 'failed'
            OR (relay_votes.status = 'pending' AND relay_votes.created_at < now() - interval '${STALE_PENDING}')
       RETURNING id::text`,
      [member, proposalId.toString(), support, nonce.toString()],
    );
    const row = claimed.rows[0];
    if (!row) return { status: "already_voted" } as const;

    const finish = (status: "confirmed" | "submitted" | "failed", txHash: string | null) =>
      tx.query("UPDATE relay_votes SET status = $2, tx_hash = $3 WHERE id = $1::bigint", [row.id, status, txHash]);

    try {
      const txHash = await treasury.voteByRelay(member, proposalId, support, nonce);
      await finish("confirmed", txHash);
      return { status: "recorded", txHash } as const;
    } catch (error) {
      if (error instanceof TreasuryError && error.pendingTxHash) {
        await finish("submitted", error.pendingTxHash);
        return { status: "pending", txHash: error.pendingTxHash } as const;
      }
      await finish("failed", null);
      return {
        status: "failed",
        contractCode: error instanceof TreasuryError ? error.contractCode : undefined,
        message: error instanceof Error ? error.message : String(error),
      } as const;
    }
  });
}


export type SettledOutcome = "confirmed" | "failed" | "expired";

export interface SettleOptions {
  /** Minimum age in ms before a submitted row is checked (default 60_000 = 1 minute). */
  minAgeMs?: number;
  /** RPC retention window in ms after which NOT_FOUND is settled as expired (default 24h). */
  retentionWindowMs?: number;
  /** Clock function for deterministic tests. */
  now?: () => number;
  /** Optional structured logger (logs one line per settled row, without phone data). */
  log?: Pick<Log, "info" | "warn">;
}

export interface SettledRow {
  proposalId: bigint;
  outcome: SettledOutcome;
  contractCode?: number;
}

const DEFAULT_MIN_AGE_MS = 60_000;
const DEFAULT_RETENTION_WINDOW_MS = 24 * 60 * 60 * 1_000;

/**
 * Checks `submitted` relay_votes older than `minAgeMs` against the chain and updates
 * them to `confirmed` or `failed` (including `expired` once past the RPC retention window).
 * Never resends a vote. RPC errors leave rows untouched for the next round.
 */
export async function settleSubmitted(
  db: Db,
  treasury: Pick<Treasury, "transactionStatus">,
  options: SettleOptions = {},
): Promise<SettledRow[]> {
  const minAgeMs = options.minAgeMs ?? DEFAULT_MIN_AGE_MS;
  const retentionWindowMs = options.retentionWindowMs ?? DEFAULT_RETENTION_WINDOW_MS;
  const nowMs = (options.now ?? (() => Date.now()))();
  const minCreatedBefore = new Date(nowMs - minAgeMs).toISOString();

  const { rows } = await db.query<{
    id: string;
    proposal_id: string;
    tx_hash: string | null;
    created_at: Date | string;
  }>(
    `SELECT id::text, proposal_id::text, tx_hash, created_at
     FROM relay_votes
     WHERE status = 'submitted' AND created_at < $1::timestamptz
     ORDER BY id ASC`,
    [minCreatedBefore],
  );

  const settled: SettledRow[] = [];

  for (const row of rows) {
    const proposalId = BigInt(row.proposal_id);
    const createdMs = new Date(row.created_at).getTime();
    const ageMs = nowMs - createdMs;

    if (!row.tx_hash) {
      if (ageMs >= retentionWindowMs) {
        await db.query("UPDATE relay_votes SET status = 'failed' WHERE id = $1::bigint AND status = 'submitted'", [
          row.id,
        ]);
        options.log?.info({ proposalId: row.proposal_id, outcome: "expired" }, "settled submitted relay vote");
        settled.push({ proposalId, outcome: "expired" });
      }
      continue;
    }

    let txResult;
    try {
      txResult = await treasury.transactionStatus(row.tx_hash);
    } catch (error) {
      options.log?.warn(
        { proposalId: row.proposal_id, err: error instanceof Error ? error.message : String(error) },
        "could not check submitted relay vote; will retry",
      );
      continue;
    }

    if (txResult.status === "success") {
      await db.query("UPDATE relay_votes SET status = 'confirmed' WHERE id = $1::bigint AND status = 'submitted'", [
        row.id,
      ]);
      options.log?.info({ proposalId: row.proposal_id, outcome: "confirmed" }, "settled submitted relay vote");
      settled.push({ proposalId, outcome: "confirmed" });
    } else if (txResult.status === "failed") {
      await db.query("UPDATE relay_votes SET status = 'failed' WHERE id = $1::bigint AND status = 'submitted'", [
        row.id,
      ]);
      const meta: Record<string, unknown> = { proposalId: row.proposal_id, outcome: "failed" };
      if (txResult.contractCode !== undefined) meta.contractCode = txResult.contractCode;
      options.log?.info(meta, "settled submitted relay vote");
      settled.push(
        txResult.contractCode !== undefined
          ? { proposalId, outcome: "failed", contractCode: txResult.contractCode }
          : { proposalId, outcome: "failed" },
      );
    } else if (ageMs >= retentionWindowMs) {
      await db.query("UPDATE relay_votes SET status = 'failed' WHERE id = $1::bigint AND status = 'submitted'", [
        row.id,
      ]);
      options.log?.info({ proposalId: row.proposal_id, outcome: "expired" }, "settled submitted relay vote");
      settled.push({ proposalId, outcome: "expired" });
    }
  }

  return settled;
}
