#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Isolate the generated test from the checkout and any other Maven build.
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/backend"
cp ../backend/pom.xml "$tmp/backend/"
mkdir "$tmp/backend/transaction-service"
cp -R ../backend/transaction-service/{pom.xml,src} "$tmp/backend/transaction-service/"
node tests/fixtures.mjs > "$tmp/backend/transaction-service/src/test/java/com/financeflow/transaction/service/PressPostgresTest.java"
cp tests/PressRacePostgresTest.java "$tmp/backend/transaction-service/src/test/java/com/financeflow/transaction/service/"
mvn -B -ntp -f "$tmp/backend/transaction-service/pom.xml" -Dtest=PressPostgresTest,PressRacePostgresTest test
cp "$tmp/backend/transaction-service/target/press-races.json" engine/target/races.json
# These two share nothing, so they run side by side. The race above ran alone to keep its timing.
suite() {
  local service=$1 script=$2 test=$3
  mkdir "$tmp/backend/$service"
  cp -R "../backend/$service/"{pom.xml,src} "$tmp/backend/$service/"
  node "$script" > "$tmp/backend/$service/src/test/java/com/financeflow/${service%-service}/service/$test.java"
  mvn -B -ntp -f "$tmp/backend/$service/pom.xml" "-Dtest=$test" "${@:4}" test > "$tmp/$service.log" 2>&1
}
# Cached total: the same Dashboard reads against analytics-service, PostgreSQL and Redis.
suite analytics-service tests/cache-postgres.mjs PressCachePostgresTest & analytics=$!
# Signed out: the same sign-ins, refreshes and sign-outs against auth-service and PostgreSQL.
suite auth-service tests/session-postgres.mjs PressSessionPostgresTest -Djunit.jupiter.execution.parallel.enabled=true & auth=$!
failed=0
wait "$analytics" || failed=1
wait "$auth" || failed=1
cat "$tmp/analytics-service.log" "$tmp/auth-service.log"
exit "$failed"
