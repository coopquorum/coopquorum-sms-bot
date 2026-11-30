-- Up Migration
-- Tables from "Storage (PostgreSQL)" in docs/API.md. No phone numbers and no
-- SMS bodies are stored: only phone hashes and parsed commands.

CREATE TABLE inbound_messages (
  id                  BIGSERIAL PRIMARY KEY,
  provider            TEXT        NOT NULL,
  provider_message_id TEXT        NOT NULL,
  phone_hash          BYTEA       NOT NULL CHECK (octet_length(phone_hash) = 32),
  command             TEXT        NOT NULL,
  received_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  status              TEXT        NOT NULL DEFAULT 'received'
                      CHECK (status IN ('received', 'replied', 'failed', 'rate_limited', 'not_registered')),
  error_code          TEXT,
  UNIQUE (provider, provider_message_id)
);
CREATE INDEX inbound_messages_phone_hash_received_at ON inbound_messages (phone_hash, received_at);

CREATE TABLE member_nonces (
  member     TEXT   PRIMARY KEY,
  last_nonce BIGINT NOT NULL CHECK (last_nonce >= 0)
);

CREATE TABLE relay_votes (
  id          BIGSERIAL PRIMARY KEY,
  member      TEXT        NOT NULL,
  proposal_id NUMERIC(20) NOT NULL CHECK (proposal_id >= 0),
  support     BOOLEAN     NOT NULL,
  nonce       BIGINT      NOT NULL,
  tx_hash     TEXT,
  status      TEXT        NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'submitted', 'confirmed', 'failed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member, proposal_id)
);

CREATE TABLE descriptions (
  hash       BYTEA       PRIMARY KEY CHECK (octet_length(hash) = 32),
  title      TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body       TEXT        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Down Migration
DROP TABLE descriptions;
DROP TABLE relay_votes;
DROP TABLE member_nonces;
DROP TABLE inbound_messages;
