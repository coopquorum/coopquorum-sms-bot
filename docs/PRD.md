# CoopQuorum: product requirements

Copied from the CoopQuorum project plan on 2026-11-28. When this file and the code disagree about what the product should do, this file wins and the code is the bug; when this file is wrong, change it in its own pull request first.

## Summary

A shared treasury for farmer and worker co-operatives. Members pay dues into it, propose spending (seeds, equipment, transport), vote, and the treasury pays out only when a proposal passes quorum. Members without smartphones vote by SMS through a bot.

## Users and the problem

- **Member:** pays dues to a treasurer they must trust, and has little say in how money is spent.
- **Treasurer / committee:** wants clear records and less suspicion.
- **Supplier:** gets paid directly by the treasury.

## Scope

In v1: membership list managed by vote; dues; proposals with an amount, recipient and description hash; one-member-one-vote; quorum and approval threshold in basis points; voting period; execution after a short delay; SMS voting through a bot that holds no funds.

Not in v1: token-weighted voting, delegation, multiple currencies in one treasury.

## Milestones

| | Deliverable | Acceptance criteria |
| --- | --- | --- |
| M0 | Bootstrap | Three repos; CI green; SPEC.md complete. |
| M1 | Contracts | Tests for every proposal kind, quorum and approval edges (exactly at threshold), delay, double vote, relay replay, relay cannot vote twice; testnet deploy. |
| M2 | Web | Full proposal lifecycle in the browser. |
| M3 | SMS bot | A simulated SMS vote is recorded on testnet; replayed SMS rejected. |
| M4 | Wave-ready | 20+ issues; THREAT_MODEL.md (relay compromise, SIM swap, committee capture). |

## Repos

| Repo | What it is |
| --- | --- |
| [`coopquorum-contracts`](https://github.com/coopquorum/coopquorum-contracts) | Soroban smart contracts (Rust) |
| [`coopquorum-web`](https://github.com/coopquorum/coopquorum-web) | Web front end (Next.js, TypeScript) |
| [`coopquorum-sms-bot`](https://github.com/coopquorum/coopquorum-sms-bot) | TypeScript service (Fastify, PostgreSQL) |
