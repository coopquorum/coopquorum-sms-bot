# coopquorum-sms-bot

Part of **CoopQuorum**. The SMS voting relay: a TypeScript service (Fastify, PostgreSQL).

CoopQuorum is a shared treasury for farmer and worker co-operatives. Members without smartphones vote by text message. They reply `YES 12` or `NO 12`, and this bot casts the vote on chain with the treasury's `vote_by_relay`. The treasury contract only lets the relay vote for members who registered their phone, once per proposal, so the bot can never move money.

## Status

- **M0 (bootstrap):** done. Service skeleton, the full API spec, phone hashing, the command parser, reply texts, the database schema and CI.
- **M3 (SMS bot):** next. A simulated SMS vote recorded on testnet, with replayed SMS rejected.

Unaudited. Testnet only.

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
node --env-file=.env --import tsx src/index.ts      # http://localhost:8080/healthz
```

The checks CI runs:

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
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to pick an issue and open a pull request |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other CoopQuorum repos

- [`coopquorum-contracts`](https://github.com/coopquorum/coopquorum-contracts): Soroban smart contracts (Rust)
- [`coopquorum-web`](https://github.com/coopquorum/coopquorum-web): web front end (Next.js, TypeScript)

## Licence

[Apache-2.0](LICENSE)
