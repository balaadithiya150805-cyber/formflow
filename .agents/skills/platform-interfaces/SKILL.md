---
name: platform-interfaces
description: Use when code needs a queue or background job, file or object storage, a cache, email, event publishing, or password hashing, or when someone proposes adding Redis, BullMQ, MinIO, Kafka, an SMTP library or any new infrastructure. Load to keep infrastructure behind ports so PostgreSQL stays the only stateful service in MVP-A.
---

# Platform interfaces (ports and adapters)

PostgreSQL is the only stateful service in MVP-A. Everything else sits behind an interface
so a department can plug in what it already runs without touching business code.

| Interface | MVP-A implementation | Later adapter (only when forced) |
|---|---|---|
| `EventPublisher` | writes to `outbox` table in the same transaction | Kafka / broker |
| `JobQueue` | none needed yet; MVP-B uses pg-boss or graphile-worker on Postgres | BullMQ + Redis |
| `Cache` | in-process LRU with TTL | Redis |
| `FileStore` | private local directory, served only via authorised endpoints | S3-compatible |
| `Mailer` | no-op logger (email is on the roadmap) | SMTP |
| `PasswordHasher` | argon2id | PBKDF2 (FIPS) |
| `Clock` / `IdGenerator` | system implementations, injectable for tests | |

## Rules
1. Business code imports the interface, never `redis`, `bullmq`, `aws-sdk`, `nodemailer`.
2. Outbox: rows `(id, tenant_id, type, payload, created_at, processed_at)`, written inside
   the business transaction. A relay (MVP-B) delivers at least once; consumers are idempotent.
3. New infrastructure needs an ADR in docs/DECISIONS.md naming the measured requirement it
   satisfies, the upgrade trigger, and the operational cost (install, patch, back up, monitor).
   "It is standard" is not a requirement.
4. Each interface has a contract test suite that every adapter must pass.
5. Configuration selects adapters through environment variables with safe defaults.

## Upgrade triggers (record in DECISIONS.md when met)
Redis: more than one API instance, or measured slow lookups. Queue throughput: measured
bottleneck on Postgres jobs. Object storage: multiple servers or large volumes. Kafka: many
independent consumers of events at scale, with measured need.

## Anti-patterns
Adding a service "because production uses it"; leaking adapter types into domain code;
enqueueing a job before the transaction commits; storing user files in a public directory.
