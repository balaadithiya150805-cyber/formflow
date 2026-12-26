# Security policy

FormFlow is an open-source student project developed with a NIC mentor. It has not been
certified or approved by NIC or any authority.

## Reporting a vulnerability
Do not open a public issue. Email TODO(security contact address) with a description, steps
to reproduce and impact. We aim to acknowledge within TODO days. Please do not include real
personal data in reports.

## Supported versions
Only the latest tagged release receives fixes.

## Security design summary
Forced row-level security for tenant isolation, argon2id password hashing, rotating refresh
tokens, parameterised queries with compiler-whitelisted identifiers, and a tamper-evident
hash-chained audit log. See docs and the `security-and-privacy` skill. Known limits are
documented, including that the audit chain does not protect against a full rewrite by a
database administrator without external anchoring.
