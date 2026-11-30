# Changelog

All notable changes to this repo are recorded here. The format follows Keep a Changelog.

## [Unreleased]

### Added

- M0: TypeScript service skeleton (Fastify 5, zod config, ESLint, Vitest), PostgreSQL schema migration, Dockerfile, docker compose for the database, and CI (lint, typecheck, test, build, migrations up/down/up, npm audit, gitleaks).
- `docs/API.md` completed: routes, SMS commands and replies, phone hash, vote flow, storage, configuration, error codes.
- `POST /v1/phone-hash` and `GET /healthz`; phone normalization and HMAC hashing; the SMS command parser; reply texts within one SMS.
