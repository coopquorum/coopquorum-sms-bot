# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-01

## Status

M3 is built and checked on testnet, on branch `m3-sms-voting`; its pull request is the next step.

## Done in the last session

- The SMS webhook for Twilio and Africa's Talking, votes through `vote_by_relay` with locked nonces, `BALANCE`, `LIST`, `HELP`, `UNAVAILABLE`, the description store, CORS for `WEB_ORIGIN`.
- 170 tests, including database tests (PGlite locally, Postgres in CI).
- Testnet: a YES vote by SMS on proposal 3 recorded, a duplicate delivery ignored, a repeat vote refused, a replayed nonce rejected (`docs/TESTNET.md`).

## In progress

- Nothing uncommitted.

## Next step

Open the M3 pull request and merge it after green CI. Then M4 in each repo: 20+ issues (read https://www.drips.network/blog/posts/creating-meaningful-issues first) and THREAT_MODEL.md (relay compromise, SIM swap, committee capture).

## Open questions

- Which SMS provider the first pilot co-op uses (Africa's Talking is assumed).
- Where the pepper is backed up in production (a human decision).

## Things that will bite you

- `PHONE_HASH_PEPPER` must stay the same forever per deployment. Changing it breaks every registration.
- The web onboarding screen must call `/v1/phone-hash`; do not reimplement the hash in the browser.
- PGlite takes about 8 s to start on a slow machine, hence `hookTimeout: 60_000` in `vitest.config.ts`. Tests that race two connections only mean something on real Postgres.
- Node gives each connection attempt 250 ms by default; on slow links every RPC call then fails with `ETIMEDOUT`. `src/index.ts` and the simulation script raise it to 2 s; keep that in any new entry point.
- Founder 3's testnet phone hash uses the simulation's test pepper, not a real one. Proposal 2 has a NO from founder 3 recorded during a network outage (see `docs/TESTNET.md`).

## Do not change without asking

- The repo and organization names.
- Commit identity: EthTobi only (`294755310+EthTobi@users.noreply.github.com`).
