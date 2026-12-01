// SMS reply texts, as listed under "Replies" in docs/API.md. Each reply must
// fit one 160-character SMS with typical values; the test checks it.

export interface ProposalLine {
  id: bigint;
  title: string;
}

/** Titles in SMS are cut to this length so replies stay in one message. */
export const SMS_TITLE_MAX = 40;

function shortTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length <= SMS_TITLE_MAX ? clean : `${clean.slice(0, SMS_TITLE_MAX - 1)}…`;
}

export const replies = {
  voteRecorded: (support: boolean, id: bigint, title: string) =>
    `Your ${support ? "YES" : "NO"} vote on #${id} "${shortTitle(title)}" is recorded. Thank you.`,
  balance: (amount: string, asset: string) => `Co-op balance: ${amount} ${asset}.`,
  list: (proposals: ProposalLine[]) =>
    `Open votes: ${proposals.map((p) => `#${p.id} ${shortTitle(p.title)}`).join("; ")}. Reply YES <number> or NO <number>.`,
  listEmpty: () => "No proposals are open for voting right now.",
  help: () => "Reply YES 12 or NO 12 to vote on proposal 12. BALANCE for the balance. LIST for open votes.",
  notRegistered: () => "This phone is not registered to vote. Ask your committee to register it.",
  rateLimited: () => "Too many messages. Please wait an hour and try again.",
  voteFailed: (id: bigint, reason: string) => `Could not record your vote on #${id}: ${reason}`,
  unavailable: () => "The co-op service cannot reach the network right now. Please try again later.",
};

/** Short reasons for VOTE_FAILED, keyed by treasury contract error code. */
export const voteFailureReasons: Record<number, string> = {
  5: "no such proposal",
  6: "voting has closed",
  7: "you already voted",
  20: "you joined after this proposal",
};

export const fallbackFailureReason = "please try again later";

export function voteFailureReason(code: number | undefined): string {
  return (code !== undefined && voteFailureReasons[code]) || fallbackFailureReason;
}
