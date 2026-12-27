#!/bin/sh
# Runs after Claude edits a file. If the file is compiled into
# backend/assistant-guard-web/dist, tells Claude the committed build is now stale.
# It only reminds. The "Transfer Guard (TeaVM build)" CI job does the enforcing.
# Paths arrive as JSON, so a Windows path has doubled backslashes.
grep -Eq '"file_path" *: *"[^"]*([/\\](TransferPolicy|GuardDecision|AccountRecord|BankDtos)\.java"|assistant-guard-web[/\\]+src[/\\])' || exit 0

cat <<'JSON'
{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"This file is compiled into backend/assistant-guard-web/dist, so the committed browser build may no longer match it. CI fails when they differ. Running `mvn -B package` in backend/assistant-guard-web (JDK 25, Maven 3.9) rebuilds dist, which is committed with the change."}}
JSON
