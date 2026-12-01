// The inbound_messages table (docs/API.md, "Storage"): deduplicates webhook
// deliveries, counts messages per phone hash for the rate limit, and keeps an
// audit trail. It stores the phone hash and the parsed command, never the
// number or the message text.
import type { Command } from "./commands.js";
import type { Queryable } from "./db.js";

export type InboundStatus = "received" | "replied" | "failed" | "rate_limited" | "not_registered";

/** Messages per phone hash per hour before the bot stops answering (docs/API.md). */
export const HOURLY_LIMIT = 10;

/** How a command is written to the audit trail: `YES 12`, `BALANCE`, ... */
export function commandLabel(c: Command): string {
  switch (c.kind) {
    case "vote":
      return `${c.support ? "YES" : "NO"} ${c.proposalId}`;
    case "balance":
      return "BALANCE";
    case "list":
      return "LIST";
    case "help":
      return "HELP";
  }
}

export interface InboundMessage {
  provider: string;
  providerMessageId: string;
  phoneHash: Buffer;
  command: string;
}

/** Records a message. Returns its id, or null when this provider message was already recorded. */
export async function recordInbound(db: Queryable, m: InboundMessage): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO inbound_messages (provider, provider_message_id, phone_hash, command)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (provider, provider_message_id) DO NOTHING
     RETURNING id::text`,
    [m.provider, m.providerMessageId, m.phoneHash, m.command],
  );
  return rows[0]?.id ?? null;
}

/** Messages from this phone hash received in the last hour, including the current one. */
export async function messagesInLastHour(db: Queryable, phoneHash: Buffer): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM inbound_messages
     WHERE phone_hash = $1 AND received_at > now() - interval '1 hour'`,
    [phoneHash],
  );
  return rows[0]!.n;
}

export async function finishInbound(
  db: Queryable,
  id: string,
  status: Exclude<InboundStatus, "received">,
  errorCode: string | null = null,
): Promise<void> {
  await db.query("UPDATE inbound_messages SET status = $2, error_code = $3 WHERE id = $1::bigint", [
    id,
    status,
    errorCode,
  ]);
}
