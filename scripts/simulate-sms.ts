// Simulates SMS votes against a real treasury (the M3 milestone check):
// runs the bot in-process with the real treasury client, signs webhook
// requests the way Twilio does, and shows a vote recorded on chain and every
// kind of replay rejected.
//
//   RELAY_SECRET_KEY=$(stellar keys show coopquorum-relay) \
//   npx tsx scripts/simulate-sms.ts <proposal-id> <phone>
//
// The member must have registered the phone's hash (print it with
// `npx tsx scripts/simulate-sms.ts --hash <phone>`), and the proposal must be
// open for voting. Uses DATABASE_URL when set, an in-memory PGlite otherwise.
import { PGlite } from "@electric-sql/pglite";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Db, Queryable } from "../src/db.js";
import { pgDb } from "../src/db.js";
import { descriptionHash } from "../src/descriptions.js";
import { normalizePhone, phoneHash } from "../src/phone.js";
import { twilioProvider, twilioSignature } from "../src/providers/twilio.js";
import { buildApp } from "../src/server.js";
import { handleSms } from "../src/sms.js";
import { createTreasury } from "../src/treasury.js";

// Test-only values: this pepper and token protect nothing real.
const PEPPER = "5e".repeat(32);
const COUNTRY = "234";
const TOKEN = "simulation-twilio-token";
const PUBLIC_URL = "https://sms.simulation.local";
const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  treasuryId: "CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU",
};
export const DEMO_DESCRIPTION = {
  title: "Testnet SMS vote demo",
  body: "Pay 1 XLM to founder 1. Created to show a vote cast by SMS through the relay.",
};

async function database(): Promise<Db> {
  if (process.env.DATABASE_URL) return pgDb(process.env.DATABASE_URL);
  const lite = new PGlite();
  const dir = join(import.meta.dirname, "..", "migrations");
  for (const f of readdirSync(dir).sort()) {
    await lite.exec(readFileSync(join(dir, f), "utf8").split("-- Down Migration")[0]!);
  }
  const wrap = (q: Pick<PGlite, "query">): Queryable => ({
    query: async (sql, params) => ({ rows: (await q.query(sql, params)).rows as never[] }),
  });
  return { ...wrap(lite), transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))), close: () => lite.close() };
}

// As in src/index.ts: slow links need more than Node's 250 ms per connection attempt.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--hash") {
    const e164 = normalizePhone(args[1] ?? "", COUNTRY);
    console.log(`phone_hash ${phoneHash(e164, PEPPER).toString("hex")}`);
    console.log(`description_hash ${descriptionHash(DEMO_DESCRIPTION)}`);
    return;
  }
  const [idArg, phone] = args;
  const relaySecret = process.env.RELAY_SECRET_KEY;
  if (!idArg || !phone || !relaySecret) throw new Error("usage: RELAY_SECRET_KEY=S... simulate-sms.ts <proposal-id> <phone>");
  const proposalId = BigInt(idArg);

  const db = await database();
  const treasury = createTreasury({ ...TESTNET, relaySecretKey: relaySecret });
  const log = { info: () => undefined, warn: console.warn, error: console.error };
  const deps = { db, treasury, pepperHex: PEPPER, defaultCountryCode: COUNTRY, assetCode: "XLM", assetDecimals: 7, log };
  const app = await buildApp(
    { PHONE_HASH_PEPPER: PEPPER, DEFAULT_COUNTRY_CODE: COUNTRY, ONBOARDING_TOKEN: "x".repeat(32), WEB_ORIGIN: "http://localhost:3000" },
    { db, sms: { provider: twilioProvider(TOKEN, PUBLIC_URL), handle: (n, s) => handleSms(deps, n, s) } },
  );

  const url = "/v1/sms/inbound/twilio";
  async function sms(messageSid: string, body: string): Promise<string> {
    const fields = { MessageSid: messageSid, From: phone!, Body: body };
    const res = await app.inject({
      method: "POST",
      url,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": twilioSignature(TOKEN, PUBLIC_URL + url, fields),
      },
      payload: new URLSearchParams(fields).toString(),
    });
    const reply = /<Message>(.*)<\/Message>/.exec(res.body)?.[1] ?? "(no reply)";
    return `${res.statusCode} ${reply.replace(/&quot;/g, '"')}`;
  }

  const put = await app.inject({
    method: "PUT",
    url: `/descriptions/${descriptionHash(DEMO_DESCRIPTION)}`,
    payload: DEMO_DESCRIPTION,
  });
  console.log(`store description          -> ${put.statusCode}`);
  console.log(`BALANCE                     -> ${await sms("SIM-BALANCE", "BALANCE")}`);
  console.log(`LIST                        -> ${await sms("SIM-LIST", "LIST")}`);
  console.log(`YES ${proposalId} (SIM-VOTE-1)         -> ${await sms("SIM-VOTE-1", `YES ${proposalId}`)}`);

  const { rows } = await db.query<{ nonce: string; tx_hash: string; status: string }>(
    "SELECT nonce::text, tx_hash, status FROM relay_votes WHERE proposal_id = $1",
    [proposalId.toString()],
  );
  const vote = rows[0];
  console.log(`relay vote                  -> ${JSON.stringify(vote)}`);
  console.log(`same delivery again         -> ${await sms("SIM-VOTE-1", `YES ${proposalId}`)}`);
  console.log(`new SMS, same vote          -> ${await sms("SIM-VOTE-2", `NO ${proposalId}`)}`);

  // A replayed relay call (the same nonce, signed again) must be refused by the contract.
  const member = await treasury.memberByPhone(phoneHash(normalizePhone(phone, COUNTRY), PEPPER));
  if (member && vote) {
    const replay = await treasury
      .voteByRelay(member, proposalId, false, BigInt(vote.nonce))
      .then((h) => `ACCEPTED ${h} (unexpected)`, (e: { contractCode?: number; message: string }) => `refused: contract error ${e.contractCode ?? e.message}`);
    console.log(`replay nonce ${vote.nonce} on chain     -> ${replay}`);
  }
  await app.close();
  await db.close();
}

await main();
