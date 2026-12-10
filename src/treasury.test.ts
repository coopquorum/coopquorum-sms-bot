import { Account, Keypair, type Transaction, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { type TreasuryOptions, contractErrorCode, createTreasury, decodeStatus, formatXlm } from "./treasury.js";

const TREASURY = "CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU";
const relay = Keypair.random();
const MEMBER = Keypair.random().publicKey();

type Server = NonNullable<TreasuryOptions["server"]>;

/** The contract call inside a built transaction: function name and decoded args. */
function call(tx: Transaction) {
  const fn = tx.operations[0] as unknown as { func: xdr.HostFunction };
  const invoke = fn.func.value as xdr.InvokeContractArgs;
  return { name: invoke.functionName.toString(), args: invoke.args.map((a: xdr.ScVal) => scValToNative(a)) };
}

function fakeServer(reads: Record<string, xdr.ScVal | Error>, write: Partial<Server> = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const server = {
    simulateTransaction: vi.fn(async (tx: Transaction) => {
      const c = call(tx);
      calls.push(c);
      const r = reads[c.name];
      if (r instanceof Error) return { error: r.message } as unknown as rpc.Api.SimulateTransactionResponse;
      return { result: { retval: r } } as unknown as rpc.Api.SimulateTransactionResponse;
    }),
    getAccount: vi.fn(async (id: string) => new Account(id, "41")),
    getLedgerEntries: vi.fn(async () => ({ entries: [] })),
    prepareTransaction: vi.fn(async (tx: Transaction) => {
      calls.push(call(tx));
      return tx;
    }),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "ab12" })),
    getTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.SUCCESS })),
    ...write,
  } as unknown as Server;
  const treasury = createTreasury({
    rpcUrl: "https://rpc.example",
    networkPassphrase: "Test SDF Network ; September 2015",
    treasuryId: TREASURY,
    relaySecretKey: relay.secret(),
    server,
    pollMs: 1,
    pollLimit: 3,
  });
  return { treasury, calls, server };
}

describe("reads", () => {
  it("decodes balance, member lookup, nonce, ids, status and description hash", async () => {
    const hash = Buffer.alloc(32, 7);
    const { treasury, calls } = fakeServer({
      balance: nativeToScVal(34_500_000_000n, { type: "i128" }),
      member_by_phone: nativeToScVal(MEMBER, { type: "address" }),
      sms_nonce: nativeToScVal(3n, { type: "u64" }),
      next_proposal_id: nativeToScVal(12n, { type: "u64" }),
      status: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Voting")]),
      proposal: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("description_hash"), val: xdr.ScVal.scvBytes(hash) }),
      ]),
    });
    expect(await treasury.balance()).toBe(34_500_000_000n);
    expect(await treasury.memberByPhone(Buffer.alloc(32, 1))).toBe(MEMBER);
    expect(await treasury.smsNonce(MEMBER)).toBe(3n);
    expect(await treasury.nextProposalId()).toBe(12n);
    expect(await treasury.status(4n)).toBe("Voting");
    expect(await treasury.descriptionHash(4n)).toBe("07".repeat(32));
    expect(calls.find((c) => c.name === "status")?.args).toEqual([4n]);
    expect(calls.find((c) => c.name === "sms_nonce")?.args).toEqual([MEMBER]);
  });

  it("returns null for an unregistered phone and refuses a short hash", async () => {
    const { treasury } = fakeServer({ member_by_phone: xdr.ScVal.scvVoid() });
    expect(await treasury.memberByPhone(Buffer.alloc(32))).toBeNull();
    await expect(treasury.memberByPhone(Buffer.alloc(31))).rejects.toThrow("32 bytes");
  });

  it("turns a contract error into its code", async () => {
    const { treasury } = fakeServer({ status: new Error("HostError: Error(Contract, #5)") });
    await expect(treasury.status(99n)).rejects.toMatchObject({ contractCode: 5 });
  });
});

describe("voteByRelay", () => {
  it("signs vote_by_relay as the relay and returns the transaction hash", async () => {
    const { treasury, calls, server } = fakeServer({});
    expect(await treasury.voteByRelay(MEMBER, 7n, true, 4n)).toBe("ab12");
    expect(calls.at(-1)).toEqual({ name: "vote_by_relay", args: [relay.publicKey(), MEMBER, 7n, true, 4n] });
    const sent = vi.mocked(server.sendTransaction).mock.calls[0]![0] as Transaction;
    expect(sent.signatures).toHaveLength(1);
    expect(sent.source).toBe(relay.publicKey());
  });

  it("reports the contract's refusal from simulation, sending nothing", async () => {
    const { treasury, server } = fakeServer(
      {},
      { prepareTransaction: vi.fn(async () => Promise.reject(new Error("simulation: Error(Contract, #10)"))) },
    );
    await expect(treasury.voteByRelay(MEMBER, 7n, true, 1n)).rejects.toMatchObject({ contractCode: 10 });
    expect(server.sendTransaction).not.toHaveBeenCalled();
  });

  it("marks a sent transaction without a result as pending, not failed", async () => {
    const { treasury } = fakeServer(
      {},
      { getTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.NOT_FOUND })) } as unknown as Partial<Server>,
    );
    await expect(treasury.voteByRelay(MEMBER, 7n, false, 2n)).rejects.toMatchObject({ pendingTxHash: "ab12" });
  });

  it("reports a failed transaction as failed", async () => {
    const { treasury } = fakeServer(
      {},
      { getTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.FAILED })) } as unknown as Partial<Server>,
    );
    const err = await treasury.voteByRelay(MEMBER, 7n, false, 2n).catch((e: unknown) => e);
    expect(err).toMatchObject({ message: expect.stringContaining("failed") });
    expect((err as { pendingTxHash?: string }).pendingTxHash).toBeUndefined();
  });
});

describe("helpers", () => {
  it("finds contract error codes in host messages", () => {
    expect(contractErrorCode("HostError: Error(Contract, #20)\nmore")).toBe(20);
    expect(contractErrorCode(new Error("timeout"))).toBeUndefined();
  });

  it.each(["Voting", "Rejected", "Passed", "Expired", "Executed", "Cancelled"])(
    "decodes the contract status %s",
    (name) => {
      expect(decodeStatus([name])).toBe(name);
    },
  );

  it("decodes statuses and refuses unknown ones", () => {
    expect(decodeStatus(["Passed"])).toBe("Passed");
    expect(decodeStatus("Expired")).toBe("Expired");
    expect(() => decodeStatus(["Pending"])).toThrow();
    expect(() => decodeStatus(["Failed"])).toThrow();
  });
});

describe("relayBalance", () => {
  it("reads the relay account native balance in stroops", async () => {
    const entryVal = xdr.LedgerEntryData.account(
      new xdr.AccountEntry({
        accountId: relay.xdrPublicKey(),
        balance: xdr.Int64.fromString("125000000"),
        seqNum: xdr.Int64.fromString("1"),
        numSubEntries: 0,
        inflationDest: null,
        flags: 0,
        homeDomain: "",
        thresholds: Buffer.alloc(4),
        signers: [],
        ext: xdr.AccountEntryExt.v0(),
      }),
    );
    const { treasury } = fakeServer(
      {},
      { getLedgerEntries: vi.fn(async () => ({ entries: [{ val: entryVal }] })) } as unknown as Partial<Server>,
    );
    expect(await treasury.relayBalance()).toBe(125_000_000n);
  });

  it("throws when the relay account is missing", async () => {
    const { treasury } = fakeServer({});
    await expect(treasury.relayBalance()).rejects.toThrow("not found");
  });

  it("formats XLM stroops cleanly", () => {
    expect(formatXlm(125_000_000n)).toBe("12.5");
    expect(formatXlm(50_000_000n)).toBe("5");
    expect(formatXlm(0n)).toBe("0");
    expect(formatXlm(123_456_789n)).toBe("12.3456789");
  });
});
