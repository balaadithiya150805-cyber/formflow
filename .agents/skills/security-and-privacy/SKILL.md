---
name: security-and-privacy
description: Use when handling user input, uploads, secrets, configuration, logging, error messages, personal or sensitive data (Aadhaar, PAN, GSTIN, mobile), or when writing README, report, or UI text that mentions compliance, DPDP, GIGW, CERT-In or certification. Also load before every merge as the security checklist. Government platform - be conservative.
---

# Security and privacy

## Input
- Validate every boundary with Zod (API) and Ajv (forms). Set body, depth and array limits.
- Parameterised queries only. Identifiers only from the compiler whitelist.
- Uploaded Form Packages are untrusted: parse with limits, safe YAML only, never evaluate.
- Future REST connectors (MVP-C): block private and link-local ranges (SSRF), allow-list
  hosts, timeouts, response size caps, read-only credentials, encrypted at rest.

## Secrets and config
No secrets in code, docs, tests or logs. `.env.example` lists names only. Keys for JWT
signing and data encryption come from the environment or a secret manager. Do not read
`.env` files; ask the human for values to be set.

## Logging and errors
Pino with redaction for tokens, passwords, sensitive IDs. Error responses expose a code
and traceId, never stack traces, SQL, or internal paths. Log security events (failed
logins, authorisation denials, tenant mismatches).

## Sensitive data
- Never store raw Aadhaar numbers. The schema linter rejects fields that look like a
  12-digit Aadhaar. Safest v0.1 position: do not collect Aadhaar at all (confirm with mentor).
- Mask PAN, GSTIN, mobile, email in UI, logs, audit payloads and exports; reveal only to roles
  that need them for a decision.
- Data minimisation: do not add fields "just in case". Retention and deletion rules are
  documented even if not yet automated.
- DPDP Act 2023 alignment points to design for: purpose limitation, notice/consent at
  collection, minimisation, accuracy, retention limits, security safeguards, breach process.

## Honest wording (README, report, slides, UI)
Allowed: "aligned with", "designed to support", "follows OWASP ASVS practices (self-assessed)".
Forbidden: "certified", "compliant" (as a legal claim), "approved by NIC", "tamper-proof",
"unhackable", any invented percentage or benchmark. Log retention (for example CERT-In
directions) is a deployment concern: describe it as a recommendation and cite the source
after verifying it. Do not state legal obligations from memory.

## Pre-merge checklist (run on every PR)
1. Tenant derived from session; cross-tenant 404 test exists for new endpoints.
2. Authorisation policy declared and tested.
3. Inputs validated, limits set, no dynamic SQL.
4. No secrets or personal data in code, fixtures, logs.
5. New dependency justified, licence checked, `pnpm audit` reviewed.
6. Errors leak nothing. Rate limits on auth-related endpoints.
7. Audit event written for state changes.
8. Docs claim nothing unmeasured or uncertified.

## AI-assisted development
Follow docs/AI-USAGE.md: no real data or secrets in prompts; generated code is untrusted
until reviewed and tested; a human merges.
