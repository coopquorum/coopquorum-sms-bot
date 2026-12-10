// The only module that talks to Stellar RPC. Reads simulate a view call;
// the one write, `vote_by_relay`, is signed with the relay key. Contract
// errors surface as `TreasuryError.contractCode` (coopquorum-contracts
// SPEC.md, "Errors").
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export type ProposalStatus = "Voting" | "Rejected" | "Passed" | "Expired" | "Executed" | "Cancelled";

export interface Treasury {
  balance(): Promise<bigint>;
  /** The relay account's native XLM balance in stroops. */
  relayBalance(): Promise<bigint>;
  /** The member whose registered phone hash this is, or null. */
  memberByPhone(phoneHash: Buffer): Promise<string | null>;
  /** The last nonce the relay used for this member; 0 if none. */
  smsNonce(member: string): Promise<bigint>;
  nextProposalId(): Promise<bigint>;
  status(id: bigint): Promise<ProposalStatus>;
  /** The proposal's description hash, lowercase hex. */
  descriptionHash(id: bigint): Promise<string>;
  /** Casts the member's vote as the relay; resolves with the transaction hash once it succeeded. */
  voteByRelay(member: string, id: bigint, support: boolean, nonce: bigint): Promise<string>;
}

export class TreasuryError extends Error {
  constructor(
    message: string,
    /** The contract's error code, when the contract refused the call. */
    readonly contractCode?: number,
    /** Set when the transaction was sent but its outcome is not known yet. */
    readonly pendingTxHash?: string,
  ) {
    super(message);
  }
}

// The contract's ProposalStatus, in SPEC.md order.
const STATUSES: readonly ProposalStatus[] = ["Voting", "Rejected", "Passed", "Expired", "Executed", "Cancelled"];

/** The contract error code in an RPC or host error message, e.g. "Error(Contract, #10)". */
export function contractErrorCode(error: unknown): number | undefined {
  const text = typeof error === "string" ? error : error instanceof Error ? error.message : JSON.stringify(error);
  const match = /Error\(Contract, #(\d+)\)/.exec(text ?? "");
  return match ? Number(match[1]) : undefined;
}

function toError(error: unknown): TreasuryError {
  if (error instanceof TreasuryError) return error;
  const code = contractErrorCode(error);
  if (code !== undefined) return new TreasuryError(`Contract error ${code}`, code);
  return new TreasuryError(error instanceof Error ? error.message : String(error));
}

/** A unit enum arrives as `["Voting"]` from `scValToNative`; accept a bare string too. */
export function decodeStatus(value: unknown): ProposalStatus {
  const name = Array.isArray(value) ? value[0] : value;
  if (typeof name === "string" && (STATUSES as readonly string[]).includes(name)) return name as ProposalStatus;
  throw new TreasuryError(`Unexpected proposal status ${JSON.stringify(value)}`);
}

function u64(value: unknown, what: string): bigint {
  if (typeof value === "bigint" && value >= 0n) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  throw new TreasuryError(`Unexpected ${what} ${String(value)}`);
}

export interface TreasuryOptions {
  rpcUrl: string;
  networkPassphrase: string;
  treasuryId: string;
  relaySecretKey: string;
  /** For tests: a stand-in for the RPC server. */
  server?: Pick<rpc.Server, "simulateTransaction" | "getAccount" | "getLedgerEntries" | "prepareTransaction" | "sendTransaction" | "getTransaction">;
  pollMs?: number;
  pollLimit?: number;
}

/** Format stroops (10^-7 XLM) as a decimal XLM string without trailing fractional zeros. */
export function formatXlm(stroops: bigint): string {
  const neg = stroops < 0n ? "-" : "";
  const abs = stroops < 0n ? -stroops : stroops;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${neg}${whole}.${frac}` : `${neg}${whole}`;
}

export function createTreasury(options: TreasuryOptions): Treasury {
  const contract = new Contract(options.treasuryId);
  const relay = Keypair.fromSecret(options.relaySecretKey);
  const server = options.server ?? new rpc.Server(options.rpcUrl, { allowHttp: options.rpcUrl.startsWith("http://") });
  const passphrase = options.networkPassphrase;
  const pollMs = options.pollMs ?? 1_000;
  const pollLimit = options.pollLimit ?? 30;
  // Any well-formed account works as the source of a read-only simulation.
  const reader = new Account(relay.publicKey(), "0");

  async function read(method: string, ...args: xdr.ScVal[]): Promise<unknown> {
    const tx = new TransactionBuilder(reader, { fee: BASE_FEE, networkPassphrase: passphrase })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();
    let sim: rpc.Api.SimulateTransactionResponse;
    try {
      sim = await server.simulateTransaction(tx);
    } catch (e) {
      throw new TreasuryError(`Can't reach the network: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (rpc.Api.isSimulationError(sim)) throw toError(sim.error);
    if (!sim.result) throw new TreasuryError(`${method} returned nothing`);
    return scValToNative(sim.result.retval);
  }

  const addr = (a: string) => new Address(a).toScVal();
  const u64Val = (n: bigint) => nativeToScVal(n, { type: "u64" });

  return {
    async balance() {
      const v = await read("balance");
      if (typeof v !== "bigint") throw new TreasuryError(`Unexpected balance ${String(v)}`);
      return v;
    },
    async relayBalance() {
      const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: relay.xdrPublicKey() }));
      let res: rpc.Api.GetLedgerEntriesResponse;
      try {
        res = await server.getLedgerEntries(key);
      } catch (e) {
        throw new TreasuryError(`Can't reach the network: ${e instanceof Error ? e.message : String(e)}`);
      }
      const entry = res.entries?.[0];
      if (!entry || !(entry.val.value instanceof xdr.AccountEntry)) {
        throw new TreasuryError(`Relay account ${relay.publicKey()} not found`);
      }
      return BigInt(entry.val.value.balance);
    },
    async memberByPhone(phoneHash) {
      if (phoneHash.length !== 32) throw new TreasuryError("A phone hash is 32 bytes.");
      const v = await read("member_by_phone", xdr.ScVal.scvBytes(phoneHash));
      if (v === null || v === undefined) return null;
      if (typeof v !== "string") throw new TreasuryError(`Unexpected member ${String(v)}`);
      return v;
    },
    async smsNonce(member) {
      return u64(await read("sms_nonce", addr(member)), "nonce");
    },
    async nextProposalId() {
      return u64(await read("next_proposal_id"), "proposal id");
    },
    async status(id) {
      return decodeStatus(await read("status", u64Val(id)));
    },
    async descriptionHash(id) {
      const p = (await read("proposal", u64Val(id))) as { description_hash?: unknown } | null;
      const h = p?.description_hash;
      if (!(h instanceof Uint8Array) || h.length !== 32) throw new TreasuryError("Unexpected proposal");
      return Buffer.from(h).toString("hex");
    },
    async voteByRelay(member, id, support, nonce) {
      let hash: string | undefined;
      try {
        const source = await server.getAccount(relay.publicKey());
        const built = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: passphrase })
          .addOperation(
            contract.call(
              "vote_by_relay",
              addr(relay.publicKey()),
              addr(member),
              u64Val(id),
              xdr.ScVal.scvBool(support),
              u64Val(nonce),
            ),
          )
          .setTimeout(60)
          .build();
        // Simulation runs the contract: a refused vote fails here, before anything is sent.
        const prepared = await server.prepareTransaction(built);
        prepared.sign(relay);
        const sent = await server.sendTransaction(prepared);
        if (sent.status === "ERROR") throw new TreasuryError("The network rejected the transaction.");
        hash = sent.hash;
        for (let i = 0; i < pollLimit; i++) {
          const got = await server.getTransaction(sent.hash);
          if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
          if (got.status === rpc.Api.GetTransactionStatus.FAILED) {
            throw new TreasuryError(`Transaction ${sent.hash} failed on the network.`);
          }
          await new Promise((r) => setTimeout(r, pollMs));
        }
        throw new TreasuryError(`No result for transaction ${sent.hash} yet.`, undefined, sent.hash);
      } catch (e) {
        const err = toError(e);
        // A network failure after sending leaves the outcome unknown, not failed.
        if (hash && err.contractCode === undefined && !err.pendingTxHash && !/failed on the network/.test(err.message)) {
          throw new TreasuryError(err.message, undefined, hash);
        }
        throw err;
      }
    },
  };
}
