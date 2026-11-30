# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-11-30

## Status

M0 is merged. The API spec now also requires CORS for the web app's origin (`WEB_ORIGIN`, PR #2). M3 has not started.

## Done in the last session

- `docs/API.md`: CORS rule for `/v1/phone-hash` and `/descriptions/:hash`, plus the `WEB_ORIGIN` variable.

## In progress

- Nothing in this repo. The web app (M2 part 3) is being built first; its onboarding screen calls `/v1/phone-hash`.

## Next step

M3: inbound SMS webhook (Africa's Talking first), `YES/NO <id>` turned into `vote_by_relay` on the testnet treasury `CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU` with per-member nonces, `BALANCE` and `LIST`, the `/descriptions` store, CORS, and database tests. The relay identity is `coopquorum-relay` in the deployer's `stellar keys` store (see the contracts repo's `docs/TESTNET.md`). Milestone check: a simulated SMS vote recorded on testnet, and a replayed SMS rejected.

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
