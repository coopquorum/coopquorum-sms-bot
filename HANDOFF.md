# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-11-30

## Status

Current milestone: M0 done on branch `m0-bootstrap` (pull request to `main`).
Local checks pass: lint, typecheck, 74 tests, build, `npm audit` (0 high). The built server was smoke-tested: `/healthz`, `/v1/phone-hash`, and a bad config exits with a clear message.

## Done in the last session

- `docs/API.md` completed: routes, commands, replies, HMAC phone hash, vote flow, storage, configuration, error codes.
- Fastify skeleton with `/healthz` and `/v1/phone-hash` (bearer token, rate limit, strict validation).
- `src/phone.ts`, `src/commands.ts`, `src/messages/en.ts`, `src/config.ts`, with tests.
- Migration `1764460800000_init.sql`, Dockerfile (non-root), docker compose for PostgreSQL, CI (including migrations up, down, up against PostgreSQL 17).

## In progress

- Nothing.

## Next step

M3, which needs the treasury deployed to testnet (contracts M1):
1. Generate the bindings into `src/stellar/`.
2. Add the provider adapters (Africa's Talking first) with signature checks and recorded-request tests.
3. Implement the vote flow, with nonces under a row lock.
4. Add the description routes.
5. Write a simulated SMS end-to-end test on testnet that includes a replayed message.

## Open questions

- Which SMS provider the first pilot co-op uses (Africa's Talking is assumed).
- Where the pepper is backed up in production (a human decision).

## Things that will bite you

- `PHONE_HASH_PEPPER` must stay the same forever per deployment. Changing it breaks every registration.
- The web onboarding screen must call `/v1/phone-hash`; do not reimplement the hash in the browser.
- Database tests are not written yet; they arrive with the routes that use the database at M3.

## Do not change without asking

- The repo and organization names.
- Commit identity: EthTobi only (`294755310+EthTobi@users.noreply.github.com`).
