#!/usr/bin/env bash
# Stands in for the claude CLI in tests. First argument is a state directory:
# each call N saves its stdin and argv there and prints response-N.json.
set -euo pipefail
dir="$1"; shift
n=$(( $(cat "$dir/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$dir/count"
cat > "$dir/stdin-$n.txt"
printf '%s\0' "$@" > "$dir/args-$n.bin"
env > "$dir/env-$n.txt"
cat "$dir/response-$n.json"
