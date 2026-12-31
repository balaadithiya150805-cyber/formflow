# Decision log (ADR-lite)

Format: ID | decision | reason | revisit when. Add new rows at the bottom; never rewrite
history, mark superseded decisions instead.

| ID | Decision | Reason | Revisit when |
|---|---|---|---|
| D-001 | PostgreSQL is the only stateful service in MVP-A | Fewer parts to install, patch, audit; load is low; Postgres covers jobs, events, sessions | Measured need (see platform-interfaces) |
| D-002 | Kysely + pg for all data access; no Prisma | Generated tables must be created and queried at runtime; one data layer means one place to get tenant context right | If team needs ORM features and accepts two clients |
| D-003 | JSON is the canonical package format; YAML accepted then normalised and discarded | Ajv/RJSF ecosystem, native JSONB, strict parsing | Never expected |
| D-004 | Returned submissions re-enter the SAME level | One rule, simpler tests, avoids re-approval of earlier levels | If NIC requires restart from level 1 |
| D-005 | Global identities + per-tenant memberships | Login before tenant context; one person, many departments | |
| D-006 | Generated tables named by generation; additive changes ALTER, breaking changes new generation; submissions keep immutable revisions | Safe evolution without losing history | Table growth becomes a problem |
| D-007 | Three DB roles (owner, ddl, app) with FORCE RLS on all tenant tables | Table owners bypass RLS otherwise; DDL power isolated | |
| D-008 | JSON Schema draft-07 | RJSF compatibility; verified `@rjsf/validator-ajv8@5.24.7` validates draft-07 schemas cleanly in P0 | RJSF supports a newer draft by default |
| D-009 | Argon2id behind a PasswordHasher interface | OWASP recommendation; FIPS fallback possible | NIC mandates FIPS-validated crypto |
| D-010 | Deferred list in SCOPE.md stays deferred | Mentor guidance: basics first | Mentor re-prioritises |
| D-011 | Audit log is hash-chained per tenant; claims limited to "tamper-evident"; anchoring is roadmap | A DBA can rewrite a whole chain | NIC provides an anchor |
| D-012 | Use product names Schema Hub / Form Studio; no sector numbers | Numbering flipped during planning; names are unambiguous | |
| D-013 | Raw Aadhaar is never collected or stored | Legal restrictions; minimisation | Mentor confirms an authorised method |
| D-014 | Job queue arrives in MVP-B as pg-boss or graphile-worker on Postgres; no Redis | Escalation needs timers only | Measured queue bottleneck |
| D-015 | Skills in `.claude/skills`, rules in AGENTS.md imported by CLAUDE.md | One source of truth for any coding agent | Tooling changes |
| D-016 | `pnpm audit` baseline at `v0.1.0`: upgraded `vite` to `6.4.6` (0 critical advisories); remaining high/moderate advisories (`react-router-dom@7.4.0` SSR/SPA advisories, `minimatch` in `eslint`/`@nestjs/cli` dev tooling) accepted for MVP-A client-only SPA / dev tooling | Avoids breaking major upgrades at release freeze | Next dependency refresh in MVP-B |

## Dependency register
| Package@version | Licence | Why needed | Alternative considered |
|---|---|---|---|
| `@nestjs/common@11.0.11`, `@nestjs/core@11.0.11`, `@nestjs/platform-express@11.0.11`, `@nestjs/swagger@11.0.7` | MIT | Backend framework and OpenAPI generation | Fastify standalone (more boilerplate for DI/OpenAPI) |
| `kysely@0.27.6`, `pg@8.14.1` | MIT | Type-safe SQL builder + raw DDL/dynamic table support (D-002) | Prisma (rejected: cannot query runtime-generated tables) |
| `argon2@0.41.1` | MIT | Argon2id password hashing (D-009) | Node `crypto.scrypt` |
| `jose@5.9.6` | MIT | Asymmetric RS256 JWT signing/verification with `kid` (v5 chosen for CJS/Jest compatibility) | `jsonwebtoken` |
| `zod@3.24.2` | MIT | Request DTO validation | `class-validator` |
| `pino@9.6.0` | MIT | Structured logging with PII redaction | `winston` |
| `@rjsf/core@5.24.7`, `@rjsf/utils@5.24.7`, `@rjsf/validator-ajv8@5.24.7` | Apache-2.0 | Schema-driven form rendering in React | Custom form renderer |
| `i18next@24.2.3`, `react-i18next@15.4.1`, `lucide-react@0.483.0` | MIT / ISC | Externalised UI strings and icons | Custom i18n context |
| `@testcontainers/postgresql@10.22.0`, `jest@29.7.0`, `supertest@7.0.0` | MIT | Unit and real-Postgres integration testing | Mocking Postgres (rejected: cannot verify RLS) |
| `ajv@8.17.1`, `ajv-formats@3.0.1` | MIT | Strict JSON Schema draft-07 validation in pure `schema-compiler` and `api` generic runtime | Custom validator |
| `yaml@2.7.0` | ISC | Safe core-schema YAML-to-JSON normalization for Form Packages | `js-yaml` |
| `react-router-dom@7.4.0`, `@tanstack/react-query@5.69.0` | MIT | Client routing and server-state caching in `apps/web` | Custom router/fetch hooks |
| `@radix-ui/react-dialog@1.1.6`, `@radix-ui/react-tabs@1.1.3` | MIT | Accessible dialog and tab primitives | Custom ARIA overlays |
| `@uiw/react-codemirror@4.23.10`, `@codemirror/lang-json@6.0.1`, `@codemirror/lang-yaml@6.1.1` | MIT | JSON/YAML Form Package editor in Schema Hub | Plain `<textarea>` |
| `autoprefixer@10.4.21`, `postcss@8.5.3` | MIT | Tailwind CSS v3 PostCSS pipeline | CSS modules |
| `@playwright/test@1.51.1`, `@axe-core/playwright@4.10.1` | Apache-2.0 / MPL-2.0 | End-to-end browser verification and WCAG 2.1 AA accessibility checks | Manual testing |
| `@dnd-kit/core@6.3.1`, `@dnd-kit/sortable@10.0.0`, `@dnd-kit/utilities@3.2.2` | MIT | Accessible drag-and-drop + keyboard sorting in Form Studio (P7) | Native HTML5 DnD (poor keyboard/a11y support) |
| `@fontsource/noto-sans@5.2.5`, `@fontsource/noto-sans-tamil@5.2.5`, `@fontsource/noto-sans-devanagari@5.2.5` | OFL-1.1 | Self-hosted offline Latin, Tamil, and Devanagari fonts (`400` and `700` weights) for zero-CDN multilingual UI and P10 PDFs (P8) | Google Fonts CDN (fails offline/air-gapped deployments) |
| `ioredis@5.6.0` | MIT | Redis client for `x-datasource` option caching (`ff:ds:<tenantId>:<code>`) with lazy connect (P10A) | Unbounded in-memory map (fails multi-instance) |
| `@aws-sdk/client-s3@3.775.0`, `@aws-sdk/s3-request-presigner@3.775.0` | Apache-2.0 | S3-compatible client & 120s presigned download URLs for private MinIO attachments (P10A) | Local filesystem uploads (not object-store portable) |
| `@types/multer@1.4.12` (dev), `@testcontainers/redis@10.22.0` (dev), `testcontainers@10.22.0` (dev) | MIT | Multer file upload types & Redis/MinIO Testcontainers for P10A integration tests | Mocked storage/cache |
| `fflate@0.8.2` | MIT | Pure-JS zero-dependency browser/Node zip creation and extraction for Admin JSON Schema Package Builder and Importer | `jszip` (larger, older CJS footprint) |
