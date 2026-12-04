# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-04

## Status

M0 to M4 are merged across the CoopQuorum repos: the roadmap in `docs/PROJECT_PLAN.md` is complete on testnet. This repo has 15 open Wave issues (#5 to #13 and #15 to #20), each labelled `wave` and a complexity (trivial 100, medium 150, high 200); about 40% are 100-point issues for newcomers.

## Done in the last session

- Issues: voting PIN (#5), holding votes from long-quiet numbers (#6), rate limit on `PUT /descriptions` (#7), personal expiring onboarding tokens (#8), an alarm for relay votes the bot did not send (#9), Swahili and Hausa replies (#10), relay fee balance in `/healthz` (#11), Prometheus metrics (#12), an onboarding-day guide (#13).
- README links the threat model.

## In progress

- Nothing uncommitted.

## Next step

The organization owner applies to Drips Wave (`docs/standards/05-waves-and-issues.md`, "Before applying"). Then deploy the web app to Vercel on testnet (needs `vercel login` with the CoopQuorum account) and host the SMS bot with Postgres (see sms-bot #19, the deploy guide). During a Wave: assign issues, review within 24 hours, merge on green CI.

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
