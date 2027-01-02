# Decisions

Architecture and product decisions for this repo, newest first. Add an entry whenever a choice is made that the PRD, SPEC or standards do not already settle. Never edit an old entry; if a decision changes, add a new entry that supersedes it.

## 2027-01-02: axios pinned to 1.23.0

- Status: accepted
- Decision: `package.json` overrides `axios` to 1.23.0.
- Reason: GHSA-6746-99mh-37fc (high) affects `axios` below 1.21.0, and `@stellar/stellar-sdk` 17.4.0 pins exactly 1.20.0, so the audit in CI failed on `main`. coopquorum-web uses the same override.
- Consequences: Drop it when the Stellar SDK ships a patched `axios`.

## 2026-12-01: A hand-written treasury client instead of generated bindings

- Status: accepted
- Context: `docs/ARCHITECTURE.md` planned generated TypeScript bindings for the treasury. The bot calls seven functions: six views and `vote_by_relay`.
- Decision: `src/treasury.ts` encodes the arguments and decodes the results by hand with `@stellar/stellar-sdk` 17.4.0, the same version and pattern as the web app's `lib/stellar.ts`, with tests on a fake RPC server.
- Consequences: No generated code to regenerate and review on every contract change. A contract change to these functions needs a matching change here; the testnet simulation (`scripts/simulate-sms.ts`) catches a mismatch, as it caught the `Rejected` status name.

## 2026-12-01: How each SMS provider is authenticated and answered

- Status: accepted
- Context: The spec said "the provider's webhook signature", but Africa's Talking does not sign webhooks. Twilio signs them over the public URL.
- Options: IP allow-lists (brittle, providers change ranges); basic auth in the callback URL (not supported everywhere); a token in the callback URL's query string.
- Decision: Twilio: check `X-Twilio-Signature` over `PUBLIC_URL` + path and the sorted form fields, and reply with TwiML in the response (no outbound API call). Africa's Talking: `?token=<SMS_WEBHOOK_SECRET>`, compared in constant time, and replies through its messaging API. Request logs never include query strings.
- Consequences: Rotating `SMS_WEBHOOK_SECRET` for Africa's Talking means updating the callback URL in its dashboard at the same time. The token is as secret as the URL, so the URL must only be configured over HTTPS.

## 2026-12-01: Database tests run on PGlite locally and Postgres in CI

- Status: accepted
- Context: The database code needs tests against real Postgres (constraints, row locks, unique violations). Docker is not always running on contributors' machines.
- Options: tests only in CI; an in-memory fake (pg-mem, which does not implement row locks faithfully); PGlite, real Postgres compiled to WebAssembly.
- Decision: `test/db.ts` gives each test file a fresh migrated database: a new schema on `DATABASE_URL` when it is set (CI runs a Postgres 17 service), PGlite otherwise. The code depends only on the small `Db` interface in `src/db.ts`.
- Consequences: `npm test` works with no setup. PGlite is single-connection, so tests of two connections racing for a lock only run against real Postgres (they are skipped without `DATABASE_URL`). PGlite takes a few seconds to start, hence the 60 s hook timeout.

## 2026-11-30: Phone hash is an HMAC with a bot-held pepper

- Status: accepted
- Context: The contract stores a 32-byte phone hash per member. There are only about 10¹⁰ phone numbers per country, so anyone can reverse a plain sha256 of a number.
- Options: plain sha256; sha256 with a public per-treasury salt (still brute-forceable); HMAC-SHA256 with a secret pepper.
- Decision: `HMAC-SHA256(PHONE_HASH_PEPPER, "coopquorum:v1:" + E164)`. The web onboarding screen gets the hash from `POST /v1/phone-hash` instead of computing it in the browser.
- Consequences: Members' numbers stay private on chain. Losing the pepper means everyone registers again, so back it up. `coopquorum-web/docs/SCREENS.md` `/onboarding` step 3 must call this endpoint (update it at M2).

## 2026-11-30: The bot hosts the description store

- Status: accepted
- Context: The web spec left the description store's host open. The bot needs proposal titles for its confirmation SMS.
- Decision: The bot serves `PUT/GET /descriptions/:hash` from its PostgreSQL (implemented at M3, or earlier if M2 needs it).
- Consequences: One service to run for off-chain data. The content is addressed by hash, so it can be mirrored to IPFS later without changing the web app.

## 2026-11-30: Strict request validation

- Status: accepted
- Decision: Fastify's validator runs with `removeAdditional: false` and `coerceTypes: false`, so unknown fields and wrong types are rejected with `VALIDATION_FAILED` rather than silently fixed.
- Reason: A tolerant parser on a money-adjacent service hides client bugs.

## 2026-11-30: Toolchain pins

- Status: accepted
- Decision: TypeScript 6.0.3 and ESLint 9.39 with `typescript-eslint` 8, the same as `coopquorum-web`, for the same reason: `typescript-eslint` does not support TypeScript 7 yet. Fastify 5, zod 4, node-pg-migrate 9 with SQL migrations.

## 2026-11-28: Project and repo names

- Status: accepted
- Context: The first names proposed were already used on GitHub.
- Options: keep the original names; choose new names that are free.
- Decision: `coopquorum` for the organization and `coopquorum-sms-bot` for this repo.
- Reason: on 2026-11-28 no GitHub account, organization or repo used the name, and no Stellar Wave repo did.
- Consequences: re-check right before creating the organization; names can be taken at any time.
