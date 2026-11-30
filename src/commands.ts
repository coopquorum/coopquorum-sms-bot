// SMS command parsing, per "SMS commands" in docs/API.md. Pure: no I/O.

export type Command =
  | { kind: "vote"; support: boolean; proposalId: bigint }
  | { kind: "balance" }
  | { kind: "list" }
  | { kind: "help" };

const YES = new Set(["YES", "Y", "NDIYO", "EH"]);
const NO = new Set(["NO", "N", "HAPANA", "A'A"]);

/** Largest proposal id the contract can hold (u64). */
const MAX_ID = 2n ** 64n - 1n;

/**
 * Parses an SMS body. Case-insensitive; extra spaces and a `#` before the
 * number are ignored. Anything unrecognised is `help`.
 */
export function parseCommand(body: string): Command {
  const words = body
    .trim()
    .toUpperCase()
    .replace(/[‘’]/g, "'")
    .split(/\s+/)
    .filter(Boolean);
  const [first, second, ...rest] = words;
  if (!first) return { kind: "help" };

  if (words.length === 1) {
    if (first === "BALANCE") return { kind: "balance" };
    if (first === "LIST") return { kind: "list" };
    return { kind: "help" };
  }

  if (rest.length === 0 && second !== undefined && (YES.has(first) || NO.has(first))) {
    const digits = second.replace(/^#/, "");
    if (/^\d{1,20}$/.test(digits)) {
      const proposalId = BigInt(digits);
      if (proposalId <= MAX_ID) {
        return { kind: "vote", support: YES.has(first), proposalId };
      }
    }
  }
  return { kind: "help" };
}
