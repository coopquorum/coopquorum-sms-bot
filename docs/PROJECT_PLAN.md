# 06. Co-operative treasury

Working name: **CoopQuorum**. Repos: `coopquorum-contracts`, `coopquorum-web`, `coopquorum-sms-bot`.

## Summary

A shared treasury for farmer and worker co-operatives. Members pay dues into it, propose spending (seeds, equipment, transport), vote, and the treasury pays out only when a proposal passes quorum. Members without smartphones vote by SMS through a bot.

## Users and the problem

- **Member:** pays dues to a treasurer they must trust, and has little say in how money is spent.
- **Treasurer / committee:** wants clear records and less suspicion.
- **Supplier:** gets paid directly by the treasury.

## Scope

In v1: membership list managed by vote; dues; proposals with an amount, recipient and description hash; one-member-one-vote; quorum and approval threshold in basis points; voting period; execution after a short delay; SMS voting through a bot that holds no funds.

Not in v1: token-weighted voting, delegation, multiple currencies in one treasury.

## Contracts (`coopquorum-contracts`)

### `treasury`

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `__constructor(asset, founders: Vec<Address>, quorum_bps: u32, approval_bps: u32, voting_secs: u64, delay_secs: u64)` | none | `InvalidConfig` | |
| `pay_dues(member, amount)` | member | `NotMember`, `InvalidAmount` | `dues_paid {member} amount` |
| `propose(member, kind: ProposalKind, description_hash: BytesN<32>) -> id` | member | `NotMember`, `TooManyOpenProposals` | `proposed {id, proposer} kind` |
| `vote(member, id, support: bool)` | member | `NotMember`, `ProposalNotFound`, `VotingClosed`, `AlreadyVoted` | `voted {id, member} support` |
| `vote_by_relay(relay, member, id, support, sms_nonce: u64)` | registered relay, with the member's prior on-chain registration of their phone hash | `NotRelay`, `NotRegisteredForSms`, `ReplayedNonce`, plus all `vote` errors | `voted {id, member} support` with `via_sms: true` |
| `execute(id)` | anyone | `NotPassed`, `DelayNotElapsed`, `AlreadyExecuted`, `InsufficientFunds` | `executed {id}` and `paid {to} amount` for payments |
| `cancel(member, id)` | proposer, before voting ends | `NotProposer`, `VotingClosed` | `cancelled {id}` |
| `proposal(id)`, `members()`, `balance()` | view | | |

`ProposalKind` is `Payment { to, amount }`, `AddMember(Address)`, `RemoveMember(Address)` or `ChangeConfig(Config)`. Members are capped at 500 (`MAX_MEMBERS`). Passing requires turnout ≥ quorum and yes votes ≥ approval share of votes cast.

SMS relay safety: a member registers `phone_hash` on chain once from their own wallet (or at an in-person onboarding where the committee's wallet sponsors the transaction and the member signs). The relay can only cast that member's vote, once per proposal, with an increasing nonce; it can never move money.

## Off-chain

- **`coopquorum-sms-bot`**: receives SMS from an SMS gateway provider's webhook (provider configurable), parses `YES 12` / `NO 12`, verifies the sender's phone against the registered hash, and calls `vote_by_relay`. Sends a confirmation SMS with the proposal title. Also answers `BALANCE` and `LIST`.
- Proposal descriptions (text, photos of quotes) are stored off-chain (IPFS or the web app's storage) and referenced by hash.

## Front end: `coopquorum-web`

Screens: treasury overview (balance, dues paid, recent payments); proposals list with status and countdown; proposal detail with description, votes and execute button; members; create proposal; SMS registration helper for committee onboarding days.

## Milestones

| | Deliverable | Acceptance criteria |
| --- | --- | --- |
| M0 | Bootstrap | Three repos; CI green; SPEC.md complete. |
| M1 | Contracts | Tests for every proposal kind, quorum and approval edges (exactly at threshold), delay, double vote, relay replay, relay cannot vote twice; testnet deploy. |
| M2 | Web | Full proposal lifecycle in the browser. |
| M3 | SMS bot | A simulated SMS vote is recorded on testnet; replayed SMS rejected. |
| M4 | Wave-ready | 20+ issues; THREAT_MODEL.md (relay compromise, SIM swap, committee capture). |

## Starter issues (after M1)

1. `treasury`: `proposals_by_status(status)` bounded view (150).
2. `treasury`: minimum dues requirement before a member can vote (200).
3. Web: proposal countdown and turnout bar (100).
4. Web: export the treasury ledger as CSV (100).
5. SMS bot: Swahili and Hausa replies (150).
6. SMS bot: rate limiting per phone number (150).
7. Docs: onboarding-day guide for committees (100).
