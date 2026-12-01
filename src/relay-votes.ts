// Casting a member's vote as the relay (docs/API.md, "Vote flow" step 5).
//
// The nonce is max(chain, database) + 1, taken while holding a row lock on
// the member's nonce, and the lock is held until the vote is submitted, so
// two messages from one member can never use the same nonce. Nonces only
// need to increase, so a vote the contract refuses leaves a harmless gap.
import type { Db } from "./db.js";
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
