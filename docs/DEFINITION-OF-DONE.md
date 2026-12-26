# Definition of done

A change is done only when all applicable items are true.

**Code**
- [ ] Inside the current release scope (scope-guard clean)
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; `pnpm test:int` if DB code changed
- [ ] Tests were written for new behaviour, including failure and hostile cases
- [ ] No secrets, real data or unmasked sensitive values in code, fixtures or logs

**Security**
- [ ] Tenant from session; cross-tenant 404 test for new endpoints
- [ ] Authorisation policy declared and tested
- [ ] Inputs validated with limits; no dynamic SQL or identifiers from clients
- [ ] Audit event written for state changes
- [ ] New dependency justified, licence checked, version pinned

**UI (if applicable)**
- [ ] Loading, empty, error, permission-denied states
- [ ] Keyboard path and visible focus; axe clean
- [ ] Tokens only; strings externalised; plain copy

**Documentation**
- [ ] docs/STATUS.md and docs/DECISIONS.md updated
- [ ] docs/REQUIREMENTS.md updated
- [ ] OpenAPI / README updated if an interface changed
- [ ] No claim of certification, approval or unmeasured performance

**Review**
- [ ] security-reviewer run on the branch; findings addressed or recorded
- [ ] A human reviewed the full diff and merges it
