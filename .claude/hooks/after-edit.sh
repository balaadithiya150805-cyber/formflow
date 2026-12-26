#!/usr/bin/env bash
# Formats the edited file if tooling is installed. Never blocks the agent.
command -v jq >/dev/null 2>&1 || exit 0
[ -d node_modules ] || exit 0
f=$(jq -r '.tool_input.file_path // empty' 2>/dev/null)
[ -n "$f" ] && [ -f "$f" ] || exit 0
case "$f" in *golden*|*/docs/*|*/.claude/*) exit 0 ;; esac
case "$f" in
  *.ts|*.tsx|*.js|*.css) pnpm -s exec prettier --write "$f" >/dev/null 2>&1 ;;
esac
exit 0
