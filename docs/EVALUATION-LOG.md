# Evaluation log

No number from this project appears in a report, slide or README unless it has a row here.
Targets are targets: write "TO BE MEASURED" until a real run exists.

| Date | Commit | Experiment | Environment (CPU/RAM/DB version) | Method | Raw result | Notes / limits |
|---|---|---|---|---|---|---|
| TODO | | | | | | |

## Planned measurements
- Compiler: time to compile and plan packages of 10 / 50 / 200 fields
- Publish: apply time and lock duration for additive vs breaking changes
- Runtime: submissions per second and p95 latency under N concurrent users
- Reference numbers: uniqueness under concurrency (count duplicates)
- Audit chain: write throughput with the per-tenant lock; verify time for N entries
- Isolation: number of cross-tenant probes attempted and leaks found
- Accessibility: axe violation counts per screen
- Configuration effort: time for a developer to publish a new form via Schema Hub versus
  hand-writing equivalent table, API and UI code (method described in advance)
