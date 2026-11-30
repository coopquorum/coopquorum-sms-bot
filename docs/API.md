# coopquorum-sms-bot specification

The public surface of this repo. Change this file first, in its own commit, then the code, then the tests. Never renumber an error code or change an event's fields after a version is tagged.

Seeded from the CoopQuorum project plan on 2026-11-28. Milestone M0 expands it with the exact types, storage keys and error codes; later milestones keep it in step with the code.

## Off-chain

- **`coopquorum-sms-bot`**: receives SMS from an SMS gateway provider's webhook (provider configurable), parses `YES 12` / `NO 12`, verifies the sender's phone against the registered hash, and calls `vote_by_relay`. Sends a confirmation SMS with the proposal title. Also answers `BALANCE` and `LIST`.
- Proposal descriptions (text, photos of quotes) are stored off-chain (IPFS or the web app's storage) and referenced by hash.
