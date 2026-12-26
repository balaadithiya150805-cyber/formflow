# Contributing

Thank you for helping. This project is a long-running open-source effort; please read
`AGENTS.md`, `docs/SCOPE.md` and `docs/GOVERNANCE.md` first.

## Workflow
1. Open or pick an issue; confirm it belongs to the current release in `docs/SCOPE.md`.
2. Branch: `feat/<phase>-<topic>`. Keep changes small and focused.
3. Write tests first for compiler, RLS, workflow, audit and auth changes.
4. Run `pnpm lint && pnpm typecheck && pnpm test` (and `pnpm test:int` for database code).
5. Update `docs/STATUS.md`, `docs/DECISIONS.md` and `docs/REQUIREMENTS.md` where relevant.
6. Open a pull request with: what changed, why, test evidence, and whether AI assistance
   was used. A reviewer other than the author must approve before merge.

## Rules
- New dependencies need a justification row in `docs/DECISIONS.md` and an allowed licence.
- No real personal data, secrets or internal documents in commits or issues.
- No claims of certification, compliance approval or unmeasured performance.
- Follow `docs/DEFINITION-OF-DONE.md`.

## Licence
Contributions are licensed under the project licence (Apache-2.0, to be confirmed).
