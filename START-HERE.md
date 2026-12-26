# FormFlow project kit: setup guide

This kit configures Claude Code (and any tool that reads AGENTS.md) to build the project in
a controlled, government-appropriate way. Copy everything in this folder into the ROOT of
your new git repository.

## 1. Install
```
cp -r formflow-kit/. your-repo/        # includes hidden .claude folder
cd your-repo
chmod +x .claude/hooks/after-edit.sh
git init && git add . && git commit -m "chore: add project kit"
```

## 2. Fill the TODOs (15 minutes)
Search for `TODO` and fill names, dates and contacts: docs/STATUS.md, docs/GOVERNANCE.md,
docs/RISKS.md (owners), SECURITY.md. Add a LICENSE file (Apache-2.0 text, after mentor
confirms). Ask the NIC mentor the 8 questions in docs/STATUS.md and record answers in
docs/DECISIONS.md.

## 3. Check the tool configuration (do not skip)
I could not test these files against your installed Claude Code version. Verify in the
official Claude Code documentation, then run the checks below:
- `.claude/settings.json`: permission rule syntax and the hook format may differ by version.
  Start Claude Code; if it reports a settings error, fix the syntax. Confirm a read of
  `.env` is refused, and that `git push` asks for confirmation.
- `.claude/hooks/after-edit.sh` needs `jq`. Without it the hook does nothing (harmless).
- Skills: start a session and ask "which skills do you see?" All 12 should be listed with
  their descriptions. If any are missing, check that the folder name equals `name` and the
  file is exactly `SKILL.md`.
- Agents: run `/agents` (or your version's equivalent) and confirm 3 agents.
- Run the "Test whether a skill triggers" prompt in docs/SESSION-PROMPTS.md.
- Measure context use at the start of a fresh session (for example with `/context`, if your
  version has it). If rules plus skill descriptions use more than a few thousand tokens,
  trim descriptions.

## 4. Working method
1. Start every session with the "Start any session" prompt in docs/SESSION-PROMPTS.md.
2. Plan mode first, approve the plan, then let the agent edit. Tests before code for the
   risky parts. One branch per task. You review every diff; the agent never merges.
3. Before each merge run the security-reviewer and scope-guard agents.
4. End every session with the end-of-session prompt so docs/STATUS.md stays true.
5. Clear context between phases. State lives in the repo, not in the chat.
6. Do not edit AGENTS.md during a session; edit between sessions.

## 5. What is in the kit
```
CLAUDE.md, AGENTS.md          rules and skill routing (CLAUDE.md imports AGENTS.md)
.claude/settings.json         permissions and hook
.claude/hooks/after-edit.sh   formats edited files if tooling exists
.claude/skills/ (12)          project-conventions, form-package-spec, schema-compiler,
                              multitenancy-and-rls, identity-auth-rbac, generic-runtime,
                              workflow-engine, audit-log, platform-interfaces,
                              security-and-privacy, testing-and-evaluation, ui-design-system
.claude/agents/ (3)           security-reviewer, scope-guard, test-writer
docs/                         STATUS, SCOPE, DECISIONS, RISKS, REQUIREMENTS, GOVERNANCE,
                              DEFINITION-OF-DONE, AI-USAGE, EVALUATION-LOG,
                              SESSION-PROMPTS, later-skills
SECURITY.md, CONTRIBUTING.md  open-source hygiene
```

## 6. Keeping token use low
Only skill names and descriptions load at session start; a skill body loads when relevant.
Later skills are NOT created yet (see docs/later-skills.md). Keep AGENTS.md under 150
lines, keep skill bodies short, move long reference material into `references/` folders
inside a skill, and prefer tests and hooks over long instructions.

## 7. First steps
1. Run the P0 kickoff prompt (docs/SESSION-PROMPTS.md).
2. Review every skill once yourself. Edit anything that does not match your decisions.
3. Take the NIC questions to your next mentor meeting.

## Caveats
- Parameters, package versions and legal or standards references mentioned in the skills
  are starting points. Verify them against official sources before relying on them
  (OWASP argon2id parameters, DPDP, GIGW, CERT-In, library licences and versions).
- Nothing here claims NIC approval or certification, and nothing should.
