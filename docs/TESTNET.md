# Testnet run: SMS voting (M3)

The M3 milestone check: a simulated SMS vote is recorded on testnet, and a replayed SMS is rejected. Run on 2026-12-01 against the demo treasury from `coopquorum-contracts/deployments/testnet.json`.

- Treasury: [`CD7Q44I7…SRLU`](https://stellar.expert/explorer/testnet/contract/CD7Q44I7BD4OEF3VL5HI23CD4V54VBESI6Y5FZZ6DRU7QGJ4IPGVSRLU)
- Relay (`config.relay`, set by proposal 0): `GC7RY4PN…Y7IG`, the `coopquorum-relay` key
- Voter: founder 3, `GCOLKTCA…5DKL`
- Phone: the test number `+234 800 000 0003`, hashed with the simulation's test pepper (`scripts/simulate-sms.ts`). Neither is used anywhere real.

## Setup

| Step | Result | Transaction |
| --- | --- | --- |
| Founder 3 registers the test phone hash `7a8e214b…9373` | `phone_registered` | signed `800a1f03…f845` |
| Founder 1 proposes paying 1 XLM to founder 1, description hash `322e0bdd…457e` | proposal 3 | [a7df5dcf…](https://stellar.expert/explorer/testnet/tx/a7df5dcfaa7a234bf486319135132ea6927d10d8066064e859f0a3ff9917d0e6) |

## The simulated SMS

`RELAY_SECRET_KEY=$(stellar keys show coopquorum-relay) npx tsx scripts/simulate-sms.ts 3 "+234 800 000 0003"`

Each SMS is a webhook request signed the way Twilio signs them, handled by the real routes and the real treasury client.

| SMS | Reply | On chain |
| --- | --- | --- |
| `YES 3` (`SIM-VOTE-1`) | `Your YES vote on #3 "Testnet SMS vote demo" is recorded. Thank you.` | `vote_by_relay` with nonce 2: [d91be20d…](https://stellar.expert/explorer/testnet/tx/d91be20de8e9f1a7675783b80bb894160c9b9755afb1162c3b4b3ca38077a5e6) |
| `SIM-VOTE-1` delivered again | none: the message id is already recorded | nothing sent |
| `NO 3` (`SIM-VOTE-2`) | `Could not record your vote on #3: you already voted` | nothing sent: answered from `relay_votes` |
| The relay's call replayed with nonce 2 | | refused in simulation: `Error(Contract, #10)` `ReplayedNonce` |

A second run, after fixing `LIST` (see below), with an empty database, so the bot itself did not know about the vote:

| SMS | Reply | On chain |
| --- | --- | --- |
| `BALANCE` | `Co-op balance: 100 XLM.` | read only |
| `LIST` | `Open votes: #3 Testnet SMS vote demo; #2 Testnet SMS vote demo. Reply YES <number> or NO <number>.` | read only |
| `YES 3` | `Could not record your vote on #3: you already voted` | refused in simulation with `AlreadyVoted` (#7); nothing sent |

## Proposal 2

An earlier run, during a network outage, showed the outage handling: `BALANCE`, `LIST` and the vote got `UNAVAILABLE` or `please try again later`, and nothing was recorded. When the network came back mid-run, its follow-up `NO 2` was recorded. That is why founder 3 has a NO vote on proposal 2 (nonce 1).

## What the run found

- `LIST` failed on the status `Rejected`, which the client had misnamed `Failed`. Fixed in `fix(treasury): decode the Rejected status`.
- On slow links Node's default 250 ms per connection attempt made every RPC request fail with `ETIMEDOUT`. Fixed in `fix(index): give each network connection attempt 2 s`.
