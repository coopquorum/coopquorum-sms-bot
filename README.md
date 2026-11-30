# coopquorum-sms-bot

Part of **CoopQuorum**. TypeScript service (Fastify, PostgreSQL).

A shared treasury for farmer and worker co-operatives. Members pay dues into it, propose spending (seeds, equipment, transport), vote, and the treasury pays out only when a proposal passes quorum. Members without smartphones vote by SMS through a bot.

## Status

Milestone M0 (bootstrap) not started. See [`HANDOFF.md`](HANDOFF.md) for the current state and the next step.

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | The full project plan: every repo, milestones, starter issues |
| [`docs/API.md`](docs/API.md) | This repo's specification |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How this repo fits into CoopQuorum |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every CoopQuorum repo |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other CoopQuorum repos

- [`coopquorum-contracts`](../coopquorum-contracts) (Soroban smart contracts (Rust))
- [`coopquorum-web`](../coopquorum-web) (Web front end (Next.js, TypeScript))

## Quick start

Added at milestone M0. It will take a new contributor from `git clone` to a running local setup.
