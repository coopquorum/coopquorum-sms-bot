# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-04

## Status

Owner account: EthTobi (`294755310+EthTobi@users.noreply.github.com`). Every commit uses this identity, with no AI co-author lines, and merges are done locally (`docs/standards/11-wave-launch.md`, Part A).

M0 to M4 are merged across the CoopQuorum repos: the roadmap in `docs/PROJECT_PLAN.md` is complete on testnet. This repo has 15 open Wave issues (#5 to #13 and #15 to #20), each labelled `wave` and a complexity (trivial 100, medium 150, high 200); about 40% are 100-point issues for newcomers.

## Done in the last session

- Issues: voting PIN (#5), holding votes from long-quiet numbers (#6), rate limit on `PUT /descriptions` (#7), personal expiring onboarding tokens (#8), an alarm for relay votes the bot did not send (#9), Swahili and Hausa replies (#10), relay fee balance in `/healthz` (#11), Prometheus metrics (#12), an onboarding-day guide (#13).
- README links the threat model.

## In progress

- Nothing uncommitted.

## Next step

Launch (Part B of `docs/standards/11-wave-launch.md`), in progress on 2026-12-04:

- **B1 identity: rewritten locally, waiting for the owner.** History rewritten with `git filter-repo` (every commit EthTobi <294755310+EthTobi@users.noreply.github.com>, no Co-Authored-By or Generated-with lines; file contents identical to before). Backups: `../history-backup-2026-12-04/*.bundle`. The owner runs `../push-rewritten-history.ps1` (force-with-lease against the old `main`). Afterwards check the contributors page shows only EthTobi. Pull request descriptions were cleaned of attribution lines (done).
- **B2 branches:** pass (only `main` on GitHub).
- **B3 testnet:** pass. Treasury `CD7Q44I7…SRLU` answers read calls; README has the deployment table.
- **B4 Vercel:** waiting for the owner to run `npx vercel login`.
- **B5 live check:** after B4.
- **B6 threat model:** pass (linked from README and SECURITY.md in all three repos).
- **B7 metadata:** pass except the GitHub homepage, which is set to the live site after B4. Descriptions, topics, manifest links and `.gitignore` done.
- **B8 readiness:** READY, every check passing (score 100%), one warning: homepage pending B4.
- **B9 issues:** 15 open (05 asks for 15+; 11 says 8 to 12; kept at 15).
- **B11 answers:** `../drips-application-answers.txt`, live-site line pending B4.
- **B12:** after B4 and B5.

The local commits on `main` since the rewrite (README, SECURITY, metadata, this file) go up with the force push; do not push before it.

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
