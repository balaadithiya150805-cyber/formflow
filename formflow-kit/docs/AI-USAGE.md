# AI-assisted development policy (project-level)

Status: DRAFT until the NIC mentor confirms institutional rules. If NIC or the college
forbids or limits AI coding tools, that rule overrides this file.

## Allowed
Drafting and reviewing code, tests, documentation and skills; explaining unfamiliar code;
generating test cases and fixtures with fake data.

## Not allowed
- Real citizen, vendor or officer data, internal NIC documents, credentials, keys or
  internal hostnames in any prompt, file or screenshot given to an AI tool.
- Letting an AI tool push, merge, deploy, or change permissions/settings unreviewed.
- Presenting AI output as verified. Generated code and claims are untrusted until reviewed
  and tested by a human.

## Practice
1. Humans review every diff line before merge; reviewers are told when a change was AI-assisted.
2. Tests come first for security-critical code (RLS, compiler, workflow, audit, auth).
3. Treat generated dependency suggestions as unverified: check existence, licence, maintenance.
4. Facts about laws, standards and versions come from official sources, cited in the
   document. If unsure, write "to be verified".
5. Record significant AI-assisted design decisions in docs/DECISIONS.md.
6. Keep the project instructions (AGENTS.md, skills) in the repository so any tool or person
   follows the same rules.
7. One AI session per branch; do not run two tools editing the same files.

## Attribution
Note AI assistance in the pull request description. Authors remain responsible for all
submitted work, including the final report.
