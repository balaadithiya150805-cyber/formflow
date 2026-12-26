---
name: identity-auth-rbac
description: Use when implementing or changing login, registration, password hashing, JWT or refresh tokens, sessions, roles, permissions, designations, department scoping, or any authorisation check. Load before writing guards, policies or auth endpoints, and when reviewing whether an endpoint is properly protected.
---

# Identity, authentication and authorisation

## Accounts
Global `identities` (email, password hash) + per-tenant `memberships` (role, department,
designation). One person may belong to several departments.

## Passwords
- Argon2id explicitly (`type: argon2id`), parameters set in config and BENCHMARKED on the
  target server (start from the current OWASP Password Storage Cheat Sheet; verify numbers).
- Hide it behind a `PasswordHasher` interface (FIPS environments may need PBKDF2).
- Max password length 128 before hashing. Rehash on login if parameters were raised.
- Never log passwords or hashes. Same error for unknown user and wrong password.

## Tokens
- Access JWT, 15 minutes, asymmetric signing keys from environment, `kid` header.
- Refresh token: random, stored HASHED in Postgres with family id and expiry; rotate on use;
  reuse of an old token revokes the whole family. Cookie: HttpOnly, Secure, SameSite=Strict.
- Logout revokes the family. Session expiry is enforced server-side.

## Roles (fixed set) + attributes
`platform_admin`, `tenant_admin`, `officer`, `applicant`. Roles are coarse; real decisions use
attributes: tenant, department, designation, ownership, workflow state.
Every endpoint declares a policy; the policy function is unit-tested.
Rules always enforced server-side:
- Applicant sees only own submissions.
- Officer sees tasks for their designation + department at the CURRENT level only.
- Nobody approves their own submission (check submitter id vs actor id).
- Only `tenant_admin` publishes forms in their tenant.

## Abuse controls
Rate-limit login and refresh per IP and per identity; lock out with backoff; constant-time
comparisons; no user enumeration in registration or reset responses.

## Tests (write first)
Password hash/verify and rehash; token rotation and reuse revocation; each role against each
endpoint (matrix test); self-approval blocked; cross-tenant 404.

## Anti-patterns
Checking roles only in the UI; role names hardcoded in handlers instead of policies;
long-lived access tokens; storing refresh tokens in clear text; trusting a role claim
without re-checking membership for sensitive actions.
