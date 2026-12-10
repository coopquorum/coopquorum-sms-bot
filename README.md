# coopquorum-sms-bot

Part of **CoopQuorum**. The SMS voting relay: a TypeScript service (Fastify, PostgreSQL).

CoopQuorum is a shared treasury for farmer and worker co-operatives. Members without smartphones vote by text message. They reply `YES 12` or `NO 12`, and this bot casts the vote on chain with the treasury's `vote_by_relay`. The treasury contract only lets the relay vote for members who registered their phone, once per proposal, so the bot can never move money.

## Status

- **M0 (bootstrap):** done. Service skeleton, the full API spec, phone hashing, the command parser, reply texts, the database schema and CI.
- **M3 (SMS bot):** done. The SMS webhook (Twilio and Africa's Talking), `YES`/`NO` votes cast with `vote_by_relay` under locked nonces, `BALANCE`, `LIST` and `HELP`, the description store and CORS for the web app. Checked on testnet: a vote by SMS recorded, duplicate deliveries ignored, repeat votes and a replayed relay nonce refused ([`docs/TESTNET.md`](docs/TESTNET.md)).
- **M4 (Wave-ready):** done. Open Wave issues with complexity labels; the threat model is in coopquorum-contracts.

Unaudited. Testnet only.

## Testnet

| What | Value |
| --- | --- |
| Treasury contract | [`CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU`](https://stellar.expert/explorer/testnet/contract/CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU) |
| Network | Stellar testnet, RPC `https://soroban-testnet.stellar.org` |
| SMS relay (`config.relay`) | `GC7RY4PN452R7CEJE5UIKLZD43IVRVR3CDCBST7XD36QXGTZKXKZY7IG` |
| Deploy record | [coopquorum-contracts deployment table](https://github.com/coopquorum/coopquorum-contracts#deployment-testnet) (transaction, ledger, deployer) |

## Architecture

```mermaid
flowchart LR
  phone([Member phone]) -- "YES 12" --> gw([SMS gateway]) -- webhook --> bot[coopquorum-sms-bot]
  bot -- vote_by_relay --> treasury[(treasury contract)]
  bot --> db[(PostgreSQL)]
```

| Path | What it is |
| --- | --- |
| `src/server.ts` | Fastify app and routes |
| `src/sms.ts` | One inbound SMS, end to end: dedupe, rate limit, member lookup, command, reply |
| `src/relay-votes.ts` | Casting a vote as the relay with a locked, never-reused nonce |
| `src/treasury.ts` | The only module that talks to Stellar RPC |
| `src/providers/` | Twilio and Africa's Talking: webhook authentication, parsing, replies |
| `src/descriptions.ts` | The description store |
| `src/inbound.ts` | Webhook deduplication, hourly counts and the audit trail |
| `src/config.ts` | Environment validation |
| `src/phone.ts` | E.164 normalization and HMAC phone hashing |
| `src/commands.ts` | SMS command parser |
| `src/messages/en.ts` | Reply texts |
| `migrations/` | PostgreSQL schema |

## Quick start

You need Node.js 22.12 or newer, plus Docker for the database.

```bash
git clone https://github.com/coopquorum/coopquorum-sms-bot.git
cd coopquorum-sms-bot
npm ci
cp .env.example .env
docker compose up -d db
DATABASE_URL=postgres://coopquorum:coopquorum@localhost:5432/coopquorum npm run migrate
node --env-file=.env --import tsx src/index.ts      # http://localhost:8080/healthz (reports relay_xlm; 503 below RELAY_MIN_XLM)
```

To try an SMS vote against the testnet treasury without an SMS provider (needs the testnet keys from `coopquorum-contracts/docs/TESTNET.md`):

```bash
npx tsx scripts/simulate-sms.ts --hash "+234 800 000 0003"     # the hash to register for the test phone
RELAY_SECRET_KEY=$(stellar keys show coopquorum-relay) npx tsx scripts/simulate-sms.ts <proposal-id> "+234 800 000 0003"
```

The checks CI runs (`npm test` needs no database: without `DATABASE_URL` it uses PGlite):

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/API.md`](docs/API.md) | Routes, SMS commands, replies, phone hash, storage, errors. This is the spec. |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Every repo, milestones, starter issues |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How this repo fits into CoopQuorum, and its trust boundaries |
| [Threat model](https://github.com/coopquorum/coopquorum-contracts/blob/main/docs/THREAT_MODEL.md) | Relay compromise, SIM swap, committee capture and the other threats, with their limits (one model for all CoopQuorum repos, kept in coopquorum-contracts) |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to pick an issue and open a pull request |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other CoopQuorum repos

- [`coopquorum-contracts`](https://github.com/coopquorum/coopquorum-contracts): Soroban smart contracts (Rust)
- [`coopquorum-web`](https://github.com/coopquorum/coopquorum-web): web front end (Next.js, TypeScript)

## Licence

[Apache-2.0](LICENSE)
