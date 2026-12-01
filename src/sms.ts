// Handles one inbound SMS, following "Vote flow" in docs/API.md, and returns
// the reply text (or null for no reply). The sender's number is used in
// memory only: it is hashed and dropped.
import { type Command, parseCommand } from "./commands.js";
import type { Db } from "./db.js";
import { findDescription } from "./descriptions.js";
import { formatAmount } from "./format.js";
import { HOURLY_LIMIT, commandLabel, finishInbound, messagesInLastHour, recordInbound } from "./inbound.js";
import { fallbackFailureReason, replies, voteFailureReason } from "./messages/en.js";
import { InvalidPhoneError, normalizePhone, phoneHash } from "./phone.js";
import type { InboundSms } from "./providers/types.js";
import { castVote } from "./relay-votes.js";
import { type Treasury, TreasuryError } from "./treasury.js";

/** LIST shows this many open proposals, looking back at most LIST_SCAN proposals. */
export const LIST_SIZE = 5;
export const LIST_SCAN = 50;

export interface Log {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface SmsDeps {
  db: Db;
  treasury: Treasury;
  pepperHex: string;
  defaultCountryCode: string;
  assetCode: string;
  assetDecimals: number;
  log: Log;
}

export async function handleSms(deps: SmsDeps, provider: string, sms: InboundSms): Promise<string | null> {
  let e164: string;
  try {
    e164 = normalizePhone(sms.from, deps.defaultCountryCode);
  } catch (error) {
    if (error instanceof InvalidPhoneError) return null;
    throw error;
  }
  const hash = phoneHash(e164, deps.pepperHex);
  const command = parseCommand(sms.text);

  const id = await recordInbound(deps.db, {
    provider,
    providerMessageId: sms.messageId,
    phoneHash: hash,
    command: commandLabel(command),
  });
  if (id === null) return null; // a webhook delivered twice is processed once

  const count = await messagesInLastHour(deps.db, hash);
  if (count > HOURLY_LIMIT) {
    await finishInbound(deps.db, id, "rate_limited");
    return count === HOURLY_LIMIT + 1 ? replies.rateLimited() : null;
  }

  try {
    const member = await deps.treasury.memberByPhone(hash);
    if (!member) {
      await finishInbound(deps.db, id, "not_registered");
      return replies.notRegistered();
    }
    const { reply, errorCode } = await answer(deps, command, member);
    await finishInbound(deps.db, id, errorCode ? "failed" : "replied", errorCode);
    return reply;
  } catch (error) {
    // Only network and decoding failures reach here; votes report their own.
    deps.log.error({ err: error instanceof Error ? error.message : String(error), messageId: id }, "sms failed");
    await finishInbound(deps.db, id, "failed", "UNAVAILABLE");
    return command.kind === "vote"
      ? replies.voteFailed(command.proposalId, fallbackFailureReason)
      : replies.unavailable();
  }
}

async function answer(
  deps: SmsDeps,
  command: Command,
  member: string,
): Promise<{ reply: string; errorCode: string | null }> {
  switch (command.kind) {
    case "help":
      return { reply: replies.help(), errorCode: null };
    case "balance": {
      const units = await deps.treasury.balance();
      return { reply: replies.balance(formatAmount(units, deps.assetDecimals), deps.assetCode), errorCode: null };
    }
    case "list": {
      const open = await openProposals(deps);
      return { reply: open.length ? replies.list(open) : replies.listEmpty(), errorCode: null };
    }
    case "vote": {
      const { proposalId: pid, support } = command;
      const outcome = await castVote(deps.db, deps.treasury, member, pid, support);
      switch (outcome.status) {
        case "recorded":
          deps.log.info({ proposal: `${pid}`, tx: outcome.txHash }, "sms vote recorded");
          return { reply: replies.voteRecorded(support, pid, await title(deps, pid)), errorCode: null };
        case "already_voted":
          return { reply: replies.voteFailed(pid, voteFailureReason(7)), errorCode: "VOTE_FAILED:7" };
        case "pending":
          deps.log.warn({ proposal: `${pid}`, tx: outcome.txHash }, "sms vote result unknown");
          return { reply: replies.voteFailed(pid, fallbackFailureReason), errorCode: "VOTE_PENDING" };
        case "failed":
          if (outcome.contractCode === undefined) {
            deps.log.error({ proposal: `${pid}`, err: outcome.message }, "sms vote failed");
          }
          return {
            reply: replies.voteFailed(pid, voteFailureReason(outcome.contractCode)),
            errorCode: `VOTE_FAILED:${outcome.contractCode ?? "network"}`,
          };
      }
    }
  }
}

/** The proposal's title from the description store, or "proposal {id}". */
async function title(deps: SmsDeps, id: bigint): Promise<string> {
  try {
    const d = await findDescription(deps.db, await deps.treasury.descriptionHash(id));
    if (d) return d.title;
  } catch (error) {
    if (!(error instanceof TreasuryError)) throw error;
  }
  return `proposal ${id}`;
}

/** The newest proposals still open for voting, newest first. */
async function openProposals(deps: SmsDeps): Promise<{ id: bigint; title: string }[]> {
  const next = await deps.treasury.nextProposalId();
  const open: { id: bigint; title: string }[] = [];
  for (let id = next - 1n; id >= 0n && id >= next - BigInt(LIST_SCAN) && open.length < LIST_SIZE; id--) {
    if ((await deps.treasury.status(id)) === "Voting") open.push({ id, title: await title(deps, id) });
  }
  return open;
}
