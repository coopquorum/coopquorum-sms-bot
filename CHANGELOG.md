# Changelog

All notable changes to this repo are recorded here. The format follows Keep a Changelog.

## [0.1.0] - 2027-01-02

### Added

- M0: TypeScript service skeleton (Fastify 5, zod config, ESLint, Vitest), PostgreSQL schema migration, Dockerfile, docker compose for the database, and CI (lint, typecheck, test, build, migrations up/down/up, npm audit, gitleaks).
- `docs/API.md` completed: routes, SMS commands and replies, phone hash, vote flow, storage, configuration, error codes.
- `POST /v1/phone-hash` and `GET /healthz`; phone normalization and HMAC hashing; the SMS command parser; reply texts within one SMS.
- M3: `POST /v1/sms/inbound/:provider` for Twilio (signed requests, TwiML replies) and Africa's Talking (callback token, replies through its API).
- M3: SMS votes cast with `vote_by_relay`, nonce = max(chain, database) + 1 under a row lock; duplicate deliveries processed once; repeat votes answered from the database; 10 messages an hour per phone, checked before any network call; `BALANCE`, `LIST`, `HELP` and an `UNAVAILABLE` reply for outages.
- M3: `PUT`/`GET /descriptions/:hash` (the description store) and CORS for `WEB_ORIGIN` on the browser-facing routes.
- M3: database tests on PGlite locally and Postgres in CI; `scripts/simulate-sms.ts` and the testnet record in `docs/TESTNET.md`.
- M4: nine Wave issues (#5 to #13) with complexity labels; the README links the project threat model.

### Fixed

- Fastify's own client errors (malformed JSON, wrong media type) answered 500; they now keep their 4xx status.
- RPC requests failed with `ETIMEDOUT` on slow links because Node gives each connection attempt only 250 ms; the bot now allows 2 s.

### Security

- Pinned `axios` 1.23.0 (GHSA-6746-99mh-37fc, high), which the Stellar SDK brings in at a vulnerable version.
