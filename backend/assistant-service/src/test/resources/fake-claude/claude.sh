#!/usr/bin/env bash
# Stands in for the claude CLI in tests. First argument is a state directory:
# each call N saves its stdin and argv there and prints response-N.json, then
# exits with the code in exit-N if that file exists.
set -euo pipefail
dir="$1"; shift
n=$(( $(cat "$dir/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$dir/count"
cat > "$dir/stdin-$n.txt"
printf '%s\0' "$@" > "$dir/args-$n.bin"
env > "$dir/env-$n.txt"
cat "$dir/response-$n.json"
[ -f "$dir/exit-$n" ] && exit "$(cat "$dir/exit-$n")"
exit 0
