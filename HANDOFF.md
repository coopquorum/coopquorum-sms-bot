# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-06

## Status

Owner account: EthTobi (`294755310+EthTobi@users.noreply.github.com`). Every commit uses this identity, with no AI co-author lines, and merges are done locally (`docs/standards/11-wave-launch.md`, Part A).

M0 to M4 are merged across the CoopQuorum repos: the roadmap in `docs/PROJECT_PLAN.md` is complete on testnet. This repo has 15 open Wave issues (#5 to #13 and #15 to #20), each labelled `wave` and a complexity (trivial 100, medium 150, high 200); about 40% are 100-point issues for newcomers.

## Done in the last session

- Issues: voting PIN (#5), holding votes from long-quiet numbers (#6), rate limit on `PUT /descriptions` (#7), personal expiring onboarding tokens (#8), an alarm for relay votes the bot did not send (#9), Swahili and Hausa replies (#10), relay fee balance in `/healthz` (#11), Prometheus metrics (#12), an onboarding-day guide (#13).
- README links the threat model.

## In progress

- Nothing uncommitted.

## Next step

Repo upkeep, spread out so the history grows steadily: security checks (Dependabot, dependency review, ClamAV scan) were added on 2026-12-17. Week of 2026-12-21: add a release workflow and tag `v0.1.0` (branch `chore/release-workflow`). Week of 2026-12-28: add `roadmap.md` (branch `docs/roadmap`). The release branch is prepared locally; before tagging, rename `## [Unreleased]` in CHANGELOG.md to `## [0.1.0] - <date>`, because the release workflow takes its notes from that section. The roadmap is written that week from the open issues.

Launch (Part B of `docs/standards/11-wave-launch.md`) is done as of 2026-12-06:

- **B1 identity:** pass. Rewritten history force-pushed on 2026-12-06 (all four repos, every commit EthTobi, no AI attribution lines). Backups stay in `../history-backup-2026-12-04/*.bundle`.
- **B2 branches:** pass (only `main` on GitHub).
- **B3 testnet:** pass. Treasury `CD7Q44I7…SRLU` answers read calls; README has the deployment table.
- **B4 live site:** pass, on GitHub Pages instead of Vercel (owner's choice, see coopquorum-web `docs/DECISIONS.md`): https://coopquorum.github.io/coopquorum-web/. `pages.yml` in coopquorum-web redeploys on every push to `main`.
- **B5 live check:** pass on 2026-12-06: overview, members, proposal 3 and the wallet chooser load live testnet data with no console errors. Descriptions and SMS sign-up show "unavailable" there because the SMS bot is not hosted.
- **B6 threat model:** pass (linked from README and SECURITY.md in all three repos).
- **B7 metadata:** pass; the GitHub homepage of all three repos is the live site.
- **B8 readiness:** READY at 100% on 2026-12-04; its only warning (homepage) is now fixed.
- **B9 issues:** 15 open per repo.
- **B11 answers:** `../drips-application-answers.txt`, complete (no [PENDING] lines).
- **B12:** next, the owner (EthTobi) applies at https://drips.network/wave: sign in as EthTobi, install the Drips GitHub App on the coopquorum organization, apply the three repos and paste the answers file, then set each issue's complexity after approval.

Still open after launch: host the SMS bot (needs Postgres; not Vercel or Pages) and point `NEXT_PUBLIC_API_URL` in `pages.yml` at it; Lighthouse performance below the 90 budget on some pages.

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
