# Architecture: coopquorum-sms-bot

How this repo fits into CoopQuorum and how it is built inside. Update it in the same pull request as any change that adds a component, a dependency between repos, or a trust boundary.

## The project as a whole

```mermaid
flowchart LR
  phone([Member phone]) -- "SMS: YES 12" --> gw([SMS gateway])
  gw -- "signed webhook" --> bot[coopquorum-sms-bot]
  bot -- "vote_by_relay (relay key)" --> treasury[(treasury contract)]
  bot --> db[(PostgreSQL)]
  web[coopquorum-web] -- "/v1/phone-hash, /descriptions" --> bot
  web -- "Stellar RPC" --> treasury
```

| Repo | What it is |
| --- | --- |
| [`coopquorum-contracts`](https://github.com/coopquorum/coopquorum-contracts) | Soroban smart contracts (Rust) |
| [`coopquorum-web`](https://github.com/coopquorum/coopquorum-web) | Web front end (Next.js, TypeScript) |
| [`coopquorum-sms-bot`](https://github.com/coopquorum/coopquorum-sms-bot) | TypeScript service (Fastify, PostgreSQL) |

This repo: **coopquorum-sms-bot** (TypeScript service (Fastify, PostgreSQL)).

## Inside this repo

Filled in at M0 from `docs/API.md`: one row per module or contract, with its path and responsibility.

| Component | Path | Responsibility |
| --- | --- | --- |
| Configuration | `src/config.ts` | Validates the environment at start-up (zod) and names any bad variable |
| HTTP server | `src/server.ts` | Fastify app: `/healthz`, `/v1/phone-hash`; the webhook and description routes arrive at M3 |
| Phone hashing | `src/phone.ts` | E.164 normalization; HMAC-SHA256 with the pepper |
| Command parser | `src/commands.ts` | `YES 12`, `NO 12`, `BALANCE`, `LIST`, `HELP`, and the Swahili and Hausa aliases |
| Replies | `src/messages/en.ts` | Reply texts, each within one SMS |
| Schema | `migrations/` | PostgreSQL tables from `docs/API.md` |
| Stellar client | `src/stellar/` (M3) | RPC, generated treasury bindings, relay signing |

## Data flow

See "Vote flow" in `docs/API.md`: signature check, then deduplication, hash and member lookup, parse, nonce under a row lock, simulate, sign as the relay, submit, record, reply.

## Trust boundaries

| Boundary | What crosses it | How it is checked |
| --- | --- | --- |
| User wallet to contract | signed invocation | `require_auth` on the acting address |
| SMS gateway to bot | webhook | Provider signature checked with `SMS_WEBHOOK_SECRET` before parsing (M3) |
| Web onboarding to bot | phone number | Bearer `ONBOARDING_TOKEN`, rate limited, never logged |
| Bot to treasury | `vote_by_relay` | The contract checks the relay address, the member's registration and the nonce. The relay can only vote. |
| Phone number to chain | phone hash | HMAC with a pepper that never leaves the bot, so the on-chain hash cannot be brute-forced |

## State

| Where | What is stored | Who can change it |
| --- | --- | --- |
| PostgreSQL | message ids, phone hashes, relay votes, nonces, descriptions | the bot only |
| Process memory | the raw phone number, for the length of one request | nobody |
| Treasury contract | votes, phone registrations | members; the relay can only vote |

## External dependencies

| Dependency | Used for | What happens if it is down |
| --- | --- | --- |
| Stellar RPC (testnet) | member lookup, simulation, submission | Votes fail with `VOTE_FAILED: please try again later`; the member can resend, and the nonce makes that safe |
| SMS gateway | inbound and outbound SMS | No SMS voting; members can still vote in the web app |
| PostgreSQL | deduplication, nonces, descriptions | `/healthz` stays up, but webhooks return 500 so the provider retries |

## Deployment

Testnet only until the mainnet milestone. Contract ids are recorded in `deployments/testnet.json` in the contracts repo.
