import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDb } from "../test/db.js";
import type { Db } from "./db.js";
import { descriptionHash, saveDescription } from "./descriptions.js";
import { phoneHash } from "./phone.js";
import { type SmsDeps, handleSms } from "./sms.js";
import { type ProposalStatus, type Treasury, TreasuryError } from "./treasury.js";

const PEPPER = "cd".repeat(32);
/** Each test phone belongs to its own member, so votes in one test don't affect another. */
const member = () => `G${from.slice(1)}`;
const SEEDS = { title: "Buy maize seed", body: "20 bags" };

let db: Db;
beforeAll(async () => {
  db = await testDb();
  await saveDescription(db, descriptionHash(SEEDS), SEEDS);
});
afterAll(() => db.close());

let phone = 0;
let from: string;
let msg = 0;
beforeEach(() => {
  // A fresh sender per test keeps the hourly counts apart.
  from = `+2348030000${String(++phone).padStart(3, "0")}`;
});

function treasury(statuses: ProposalStatus[] = ["Voting", "Executed", "Voting"], registered = true) {
  let chainNonce = 0n;
  return {
    memberByPhone: vi.fn(async (h: Buffer) => (registered && h.equals(phoneHash(from, PEPPER)) ? member() : null)),
    transactionStatus: vi.fn(async () => ({ status: "not_found" as const })),
    balance: vi.fn(async () => 34_500_000_000n),
    nextProposalId: vi.fn(async () => BigInt(statuses.length)),
    status: vi.fn(async (id: bigint) => {
      const s = statuses[Number(id)];
      if (!s) throw new TreasuryError("Contract error 5", 5);
      return s;
    }),
    descriptionHash: vi.fn(async (id: bigint) => (id === 0n ? descriptionHash(SEEDS) : "e".repeat(64))),
    smsNonce: vi.fn(async () => chainNonce),
    voteByRelay: vi.fn(async (_m: string, id: bigint, _s: boolean, nonce: bigint) => {
      if (statuses[Number(id)] !== "Voting") throw new TreasuryError("Contract error 6", 6);
      chainNonce = nonce;
      return `tx${nonce}`;
    }),
  } satisfies Treasury;
}

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function deps(t: Treasury): SmsDeps {
  return { db, treasury: t, pepperHex: PEPPER, defaultCountryCode: "234", assetCode: "XLM", assetDecimals: 7, log };
}

const send = (t: Treasury, text: string, sender = from, messageId = `SM${++msg}`) =>
  handleSms(deps(t), "twilio", { messageId, from: sender, text });

async function status(messageId: string) {
  const { rows } = await db.query<{ status: string; error_code: string | null; command: string }>(
    "SELECT status, error_code, command FROM inbound_messages WHERE provider_message_id = $1",
    [messageId],
  );
  return rows[0];
}

describe("handleSms", () => {
  it("records a YES vote and names the proposal", async () => {
    const t = treasury();
    expect(await send(t, "yes #0", from, "V1")).toBe('Your YES vote on #0 "Buy maize seed" is recorded. Thank you.');
    expect(t.voteByRelay).toHaveBeenCalledWith(member(), 0n, true, 1n);
    expect(await status("V1")).toEqual({ status: "replied", error_code: null, command: "YES 0" });
  });

  it("refuses a second vote on the same proposal from the database", async () => {
    const t = treasury();
    await send(t, "NO 2");
    expect(await send(t, "YES 2", from, "V2")).toBe("Could not record your vote on #2: you already voted");
    expect(t.voteByRelay).toHaveBeenCalledTimes(1);
    expect((await status("V2"))?.error_code).toBe("VOTE_FAILED:7");
  });

  it("explains a vote the contract refuses", async () => {
    expect(await send(treasury(), "YES 1")).toBe("Could not record your vote on #1: voting has closed");
  });

  it("processes a webhook delivered twice only once", async () => {
    const t = treasury();
    expect(await send(t, "YES 0", from, "DUP")).toContain("is recorded");
    expect(await send(t, "YES 0", from, "DUP")).toBeNull();
    expect(t.voteByRelay).toHaveBeenCalledTimes(1);
  });

  it("answers BALANCE and LIST (newest first, untitled ones by number)", async () => {
    const t = treasury();
    expect(await send(t, "balance")).toBe("Co-op balance: 3,450 XLM.");
    expect(await send(t, " LIST ")).toBe(
      "Open votes: #2 proposal 2; #0 Buy maize seed. Reply YES <number> or NO <number>.",
    );
    expect(await send(treasury(["Executed"]), "LIST")).toBe("No proposals are open for voting right now.");
  });

  it("answers HELP for anything else", async () => {
    expect(await send(treasury(), "hello there")).toMatch(/^Reply YES 12 or NO 12/);
  });

  it("tells an unregistered phone how to register, and never calls the relay", async () => {
    const t = treasury(undefined, false);
    expect(await send(t, "YES 0", from, "U1")).toMatch(/not registered/);
    expect(t.voteByRelay).not.toHaveBeenCalled();
    expect((await status("U1"))?.status).toBe("not_registered");
  });

  it("answers the 11th message in an hour once, then stays silent, before any network call", async () => {
    const t = treasury();
    for (let i = 0; i < 10; i++) await send(t, "HELP");
    expect(t.memberByPhone).toHaveBeenCalledTimes(10);
    expect(await send(t, "BALANCE", from, "R11")).toBe("Too many messages. Please wait an hour and try again.");
    expect(await send(t, "BALANCE", from, "R12")).toBeNull();
    expect(t.memberByPhone).toHaveBeenCalledTimes(10);
    expect((await status("R12"))?.status).toBe("rate_limited");
  });

  it("says the network is unavailable when RPC is down", async () => {
    const t = treasury();
    t.balance.mockRejectedValueOnce(new TreasuryError("Can't reach the network"));
    expect(await send(t, "BALANCE", from, "N1")).toBe(
      "The co-op service cannot reach the network right now. Please try again later.",
    );
    expect(await status("N1")).toMatchObject({ status: "failed", error_code: "UNAVAILABLE" });
  });

  it("ignores a sender that is not a phone number, storing nothing", async () => {
    expect(await send(treasury(), "YES 0", "COOP-ALERTS", "X1")).toBeNull();
    expect(await status("X1")).toBeUndefined();
  });

  it("stores no number or message text", async () => {
    await send(treasury(), "YES 0 please count me", from, "P1");
    const { rows } = await db.query("SELECT * FROM inbound_messages WHERE provider_message_id = 'P1'");
    expect(JSON.stringify(rows)).not.toContain(from.slice(1));
    expect(JSON.stringify(rows)).not.toContain("please");
  });
});
