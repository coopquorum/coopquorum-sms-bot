# coopquorum-sms-bot specification

The public surface of this repo: its HTTP routes, the SMS commands it understands, the replies it sends, how it derives phone hashes, what it stores and its error codes. Change this file first, in its own commit, then the code, then the tests. Never renumber an error code once a version is tagged.

Seeded from the CoopQuorum project plan on 2026-11-28 and completed at milestone M0 on 2026-11-30. The contract surface it builds on is [`coopquorum-contracts/SPEC.md`](https://github.com/coopquorum/coopquorum-contracts/blob/main/SPEC.md).

## What it does

- Receives SMS from an SMS gateway's webhook, parses `YES 12` or `NO 12`, finds the member whose registered phone hash matches the sender, and calls the treasury's `vote_by_relay`. It replies with a confirmation that names the proposal.
- Answers `BALANCE`, `LIST` and `HELP`.
- Computes phone hashes for the web app's onboarding screen.
- Hosts the proposal description store that the web app and its own replies read.

The bot signs only as the relay. The treasury contract lets the relay cast votes for registered members and nothing else, so the bot holds no funds and can move none.

## Phone hash

```
phone_hash = HMAC-SHA256(key = PHONE_HASH_PEPPER, message = "coopquorum:v1:" + E164)
```

- `E164` is the number in E.164 form: `+` followed by the country code and the number, with digits only (for example `+2348031234567`). `normalizePhone` turns local input into this form using `DEFAULT_COUNTRY_CODE`, and rejects anything else.
- `PHONE_HASH_PEPPER` is a secret of at least 32 random bytes, hex-encoded, held only by the bot. It stops anyone from reversing an on-chain hash by brute force: there are only about 10¹⁰ numbers per country, so an unkeyed hash would be easy to reverse.
- If the pepper is lost or changed, every registration stops matching, and members must register again. Keep a backup of it.
- The result is 32 bytes, the `BytesN<32>` that `register_phone` stores.

## HTTP routes

Every route takes and returns JSON with declared schemas. Errors use the shape `{ "error": { "code": string, "message": string } }`.

| Method | Path | Auth | Request | Response |
| --- | --- | --- | --- | --- |
| `GET` | `/healthz` | none | none | `200 { "status": "ok", "relay_xlm": "12.5" \| null }` or `503 { "status": "relay_low", "relay_xlm": "..." }` |
| `POST` | `/v1/phone-hash` | `Authorization: Bearer <ONBOARDING_TOKEN>` | `{ "phone": string }` | `200 { "phone_hash": hex64, "last4": string }` |
| `POST` | `/v1/sms/inbound/:provider` | the provider's webhook signature | the provider's form or JSON body | `200`, with the reply SMS sent through the provider |
| `PUT` | `/descriptions/:hash` | none | `{ "title": string, "body": string }` | `201` when stored, `200` when already present |
| `GET` | `/descriptions/:hash` | none | none | `200 { "title", "body" }` or `404` |

Rules:

- **`/healthz`** reports the relay account's native XLM balance as `relay_xlm` (cached for 1 minute to avoid hammering the RPC). When the balance falls below `RELAY_MIN_XLM`, it returns `503` with `status: "relay_low"`. If the RPC call fails, it returns `200` with `relay_xlm: null`.
- **`/v1/phone-hash`** is rate limited to 30 requests a minute per IP address. It never logs the phone number. `last4` is the last four digits, for the committee to confirm out loud.
- **`/v1/sms/inbound/:provider`**
  - `:provider` is one of `africastalking` or `twilio`, selected by `SMS_PROVIDER`.
  - A request whose authentication fails gets a `401` and is never parsed. How each provider authenticates:
    - **`twilio`**: the `X-Twilio-Signature` header must equal base64 HMAC-SHA1, keyed with `SMS_WEBHOOK_SECRET` (the Twilio auth token), of `PUBLIC_URL` + the request path, followed by every form field name and value sorted by name, as Twilio documents. Fields used: `MessageSid`, `From`, `Body`.
    - **`africastalking`**: Africa's Talking does not sign webhooks, so the callback URL carries the secret: `?token=<SMS_WEBHOOK_SECRET>`, compared in constant time. The query string is never logged. Fields used: `id`, `from`, `text`.
  - **Replies.** For `twilio` the reply is the webhook response itself: TwiML `<Response><Message>…</Message></Response>` (`text/xml`), or an empty `<Response/>` when there is nothing to send. For `africastalking` the response is an empty `200` and the reply is sent through its SMS API (`POST /version1/messaging`, `api.sandbox.africastalking.com` when `SMS_PROVIDER_USERNAME` is `sandbox`). A failed send is logged, never retried by sending twice.
  - The provider's message id is stored, so a webhook delivered twice is processed once.
  - Inbound SMS is rate limited to 10 messages an hour per phone hash. Further messages get the `RATE_LIMITED` reply once, then nothing.
- **CORS.** The web app calls `/v1/phone-hash` and `/descriptions/:hash` from the browser. Those routes answer CORS requests from `WEB_ORIGIN` only, allowing the `Authorization` and `Content-Type` headers; every other origin gets no CORS headers. The webhook and `/healthz` never send CORS headers.
- **`/descriptions/:hash`**
  - `:hash` is the lowercase hex sha256 of the canonical JSON document. Canonical JSON means keys sorted and no whitespace: `{"body":…,"title":…}`.
  - `PUT` recomputes the hash and rejects a mismatch with `HASH_MISMATCH`.
  - `title` is limited to 1–120 characters and `body` to 1–20,000.

## SMS commands

Commands are case-insensitive and ignore extra spaces and a `#` before the number, so `yes 12`, `Yes #12` and ` YES  12 ` are all `YES 12`.

| Command | Effect | Reply |
| --- | --- | --- |
| `YES <id>` / `NO <id>` | `vote_by_relay(relay, member, id, support, nonce)` | `VOTE_RECORDED` |
| `BALANCE` | reads `balance()` | `BALANCE` |
| `LIST` | the 5 newest proposals whose status is `Voting`, looking at most at the 50 newest proposals | `LIST` or `LIST_EMPTY` |
| `HELP`, or anything not recognised | none | `HELP` |

The words `Y`, `N`, `NDIYO`/`HAPANA` (Swahili) and `EH`/`A'A` (Hausa) are accepted as aliases for `YES` and `NO`. Replies are in English at M0; Swahili and Hausa replies are starter issue 5.

### Replies

Each reply fits in one 160-character SMS when placeholders are filled with typical values. The text lives in `src/messages/en.ts`.

| Key | Text |
| --- | --- |
| `VOTE_RECORDED` | `Your {YES/NO} vote on #{id} "{title}" is recorded. Thank you.` |
| `BALANCE` | `Co-op balance: {amount} {asset}.` |
| `LIST` | `Open votes: #{id} {title}; #{id} {title}. Reply YES <number> or NO <number>.` |
| `LIST_EMPTY` | `No proposals are open for voting right now.` |
| `HELP` | `Reply YES 12 or NO 12 to vote on proposal 12. BALANCE for the balance. LIST for open votes.` |
| `NOT_REGISTERED` | `This phone is not registered to vote. Ask your committee to register it.` |
| `RATE_LIMITED` | `Too many messages. Please wait an hour and try again.` |
| `VOTE_FAILED` | `Could not record your vote on #{id}: {reason}` |
| `UNAVAILABLE` | `The co-op service cannot reach the network right now. Please try again later.` |

`{title}` is the proposal's title from the description store, cut to 40 characters. A proposal whose description is not in the store is shown as `proposal {id}`.

For `VOTE_FAILED`, `{reason}` is the short form of the contract error: `voting has closed`, `you already voted`, `no such proposal`, or `you joined after this proposal`. Any other failure reads `please try again later` and is logged. A vote that was sent but whose result is not known yet also reads `please try again later`; sending it again gets `you already voted` once it has landed.

`UNAVAILABLE` answers `BALANCE`, `LIST` or the member lookup when the network cannot be reached.

## Vote flow

1. Verify the webhook signature. Normalize the sender's number (a number that cannot be normalized gets no reply) and compute `phone_hash`. Parse the command.
2. Store the provider message id with the phone hash and the parsed command. A duplicate stops here, with no reply.
3. Check the rate limit before any network call: count this phone hash's messages in the last hour, including this one. The 11th gets `RATE_LIMITED`; later ones get no reply.
4. Look up the member with the treasury's `member_by_phone(phone_hash)`. If there is none, reply `NOT_REGISTERED`.
5. For a vote:
   - If `relay_votes` already has a `submitted` or `confirmed` vote by this member on this proposal, reply `VOTE_FAILED` with `you already voted` without touching the chain.
   - Take `nonce = max(sms_nonce(member) on chain, last nonce in the database) + 1` inside a database transaction that locks the member's row, and keep the lock until the vote is submitted, so two messages from one member never use the same nonce.
   - Build `vote_by_relay`, simulate it, sign it with `RELAY_SECRET_KEY`, and submit it.
   - Record the transaction hash and the result. A vote that failed can be sent again.
6. Reply, and set the message's `status` (`replied`, `failed`, `rate_limited` or `not_registered`).

The raw phone number is used only in memory during the request. The database stores the phone hash, never the number.

## Storage (PostgreSQL)

| Table | Columns | Purpose |
| --- | --- | --- |
| `inbound_messages` | `id`, `provider`, `provider_message_id` (unique per provider), `phone_hash`, `command`, `received_at`, `status`, `error_code` | Deduplication and an audit trail. No message bodies or numbers are stored. |
| `relay_votes` | `id`, `member`, `proposal_id`, `support`, `nonce`, `tx_hash`, `status`, `created_at`; unique `(member, proposal_id)` | What the relay submitted |
| `member_nonces` | `member` (primary key), `last_nonce` | The nonce source of truth, alongside the chain |
| `descriptions` | `hash` (primary key), `title`, `body`, `created_at` | The description store |

## Configuration

| Variable | Meaning |
| --- | --- |
| `STELLAR_NETWORK`, `STELLAR_RPC_URL`, `STELLAR_NETWORK_PASSPHRASE` | Network |
| `TREASURY_ID` | The treasury contract (`C...`). Required from M3 |
| `ASSET_CODE`, `ASSET_DECIMALS` | For the `BALANCE` reply |
| `DATABASE_URL` | PostgreSQL |
| `PORT`, `LOG_LEVEL` | Service |
| `RELAY_SECRET_KEY` | The relay account's secret key (`S...`). The treasury's `config.relay` must be this account. |
| `RELAY_MIN_XLM` | Minimum native XLM balance for `/healthz` to stay healthy (default `5`) |
| `PHONE_HASH_PEPPER` | 64+ hex characters, secret |
| `DEFAULT_COUNTRY_CODE` | Digits, for local numbers without `+`, for example `234` |
| `ONBOARDING_TOKEN` | Bearer token for `/v1/phone-hash`, 32+ characters |
| `WEB_ORIGIN` | The web app's origin, for example `https://app.example.org`, allowed by CORS |
| `SMS_PROVIDER` | `africastalking` or `twilio` |
| `SMS_PROVIDER_API_KEY`, `SMS_PROVIDER_USERNAME`, `SMS_PROVIDER_SENDER` | Provider credentials and sender id |
| `SMS_WEBHOOK_SECRET` | The Twilio auth token, or the Africa's Talking callback token; 16+ characters |
| `PUBLIC_URL` | The bot's public base URL as the provider calls it, for example `https://sms.example.org` (Twilio signs it) |

The service validates every variable at start-up and exits with a message naming the bad one.

## Error codes (HTTP)

| Code | Status | Meaning |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | Body or parameters do not match the schema |
| `INVALID_PHONE` | 400 | Number cannot be normalized to E.164 |
| `HASH_MISMATCH` | 400 | Description does not hash to `:hash` |
| `UNAUTHORIZED` | 401 | Missing or wrong bearer token, or bad webhook signature |
| `NOT_FOUND` | 404 | No such description |
| `UNKNOWN_PROVIDER` | 404 | `:provider` is not the configured provider |
| `RATE_LIMITED` | 429 | Too many requests |
| `INTERNAL` | 500 | Unexpected error (logged with a request id) |
