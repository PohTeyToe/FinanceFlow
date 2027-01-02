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
# These share nothing, so they run side by side. The race above ran alone to keep its timing.
suite() {
  local service=$1 script=$2 test=$3
  mkdir "$tmp/backend/$service"
  cp -R "../backend/$service/"{pom.xml,src} "$tmp/backend/$service/"
  node "$script" > "$tmp/backend/$service/src/test/java/com/financeflow/${service%-service}/service/$test.java"
  mvn -B -ntp -f "$tmp/backend/$service/pom.xml" "-Dtest=$test" "${@:4}" test > "$tmp/$service.log" 2>&1
}
# Cached total: the same Dashboard reads against analytics-service, PostgreSQL and Redis.
suite analytics-service tests/cache-postgres.mjs PressCachePostgresTest & analytics=$!
# Month end: the same payments around New Year, with the server's clock in each time zone. A checkout
# of its own, because the test changes the JVM's time zone.
month_suite() {
  local service="$tmp/months/analytics-service"
  mkdir -p "$service"
  cp ../backend/pom.xml "$tmp/months/"
  cp -R ../backend/analytics-service/{pom.xml,src} "$service/"
  node tests/months-postgres.mjs > "$service/src/test/java/com/financeflow/analytics/service/PressMonthPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressMonthPostgresTest test
}
month_suite > "$tmp/months.log" 2>&1 & months=$!
# Power cut: the same transfers with PostgreSQL killed on the same lines. A checkout and a database of
# its own, because every cut takes the whole server down.
power_suite() {
  local service="$tmp/power/transaction-service"
  mkdir -p "$service"
  cp ../backend/pom.xml "$tmp/power/"
  cp -R ../backend/transaction-service/{pom.xml,src} "$service/"
  node tests/power-postgres.mjs > "$service/src/test/java/com/financeflow/transaction/service/PressPowerPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressPowerPostgresTest test
}
power_suite > "$tmp/power.log" 2>&1 & power=$!
# Locks: every order two crossing payments can take, each on its own connection. A checkout of its own, so
# it can run next to the others.
locks_suite() {
  local service="$tmp/locks/transaction-service"
  mkdir -p "$service"
  cp ../backend/pom.xml "$tmp/locks/"
  cp -R ../backend/transaction-service/{pom.xml,src} "$service/"
  node tests/locks-postgres.mjs > "$service/src/test/java/com/financeflow/transaction/service/PressLocksPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressLocksPostgresTest -Djunit.jupiter.execution.parallel.enabled=true \
    -Djunit.jupiter.execution.parallel.config.strategy=fixed -Djunit.jupiter.execution.parallel.config.fixed.parallelism=6 test || return
  # Parts: every way to take the bank apart. It waits for Locks, because one more suite at once would slow down the ones that run in real time.
  node tests/parts-postgres.mjs > "$service/src/test/java/com/financeflow/transaction/service/PressPartsPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressPartsPostgresTest test || return
  # Tester: the checker people download, over HTTP, against the same bank whole and with parts missing.
  node tests/tester-postgres.mjs > "$service/src/test/java/com/financeflow/transaction/service/PressTesterPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressTesterPostgresTest "-Dpress.checker=$PWD/engine/retry-check.mjs" test
}
locks_suite > "$tmp/locks.log" 2>&1 & locks=$!
# Signed out: the same sign-ins, refreshes and sign-outs against auth-service and PostgreSQL.
# Again: the same buttons through account-service and auth-service, with the production schema. It waits for
# Signed out, because one more suite at once would slow down the ones that run in real time.
again_suite() {
  local name service
  mkdir "$tmp/again"
  cp ../backend/pom.xml "$tmp/again/"
  for name in account auth; do
    service="$tmp/again/$name-service"
    mkdir "$service"
    cp -R "../backend/$name-service/"{pom.xml,src} "$service/"
    node tests/again-postgres.mjs "$name" > "$service/src/test/java/com/financeflow/$name/service/PressAgainPostgresTest.java"
    mvn -B -ntp -f "$service/pom.xml" -Dtest=PressAgainPostgresTest "-Dpress.schema=$(cd ../backend && pwd)/init-db.sql" test || return
  done
}
{ suite auth-service tests/session-postgres.mjs PressSessionPostgresTest -Djunit.jupiter.execution.parallel.enabled=true \
  && again_suite > "$tmp/again.log" 2>&1; } & auth=$!
# Timed out: compare the breaker model with the gateway's Resilience4j and package the gateway,
# then replay the examples in real time through it, transaction-service and PostgreSQL.
gateway_suite() {
  local gateway="$tmp/backend/api-gateway" service="$tmp/gateway/transaction-service"
  mkdir -p "$gateway/src/test/java/com/financeflow/gateway" "$gateway/src/test/resources" "$tmp/gateway"
  cp ../backend/api-gateway/pom.xml "$gateway/"
  cp -R ../backend/api-gateway/src/main "$gateway/src/"
  cp tests/PressBreakerTest.java "$gateway/src/test/java/com/financeflow/gateway/"
  node tests/breaker-traces.mjs > "$gateway/src/test/resources/press-breaker.json"
  mvn -B -ntp -f "$gateway/pom.xml" -Dtest=PressBreakerTest package || return
  cp ../backend/pom.xml "$tmp/gateway/"
  mkdir "$service"
  cp -R ../backend/transaction-service/{pom.xml,src} "$service/"
  node tests/gateway-postgres.mjs > "$service/src/test/java/com/financeflow/transaction/service/PressGatewayPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressGatewayPostgresTest "-Dpress.gateway=$gateway/target/api-gateway-1.0.0-SNAPSHOT.jar" \
    -Djunit.jupiter.execution.parallel.enabled=true -Djunit.jupiter.execution.parallel.config.strategy=fixed \
    -Djunit.jupiter.execution.parallel.config.fixed.parallelism=16 test
}
gateway_suite > "$tmp/gateway.log" 2>&1 & gateway=$!
# Second thoughts: the same yes and no through assistant-service, a line that loses replies,
# transaction-service in its own process and one PostgreSQL behind both.
assistant_suite() {
  local bank="$tmp/backend/transaction-service" service="$tmp/backend/assistant-service"
  mvn -B -ntp -f "$bank/pom.xml" -DskipTests package || return
  mkdir "$service"
  cp -R ../backend/assistant-service/{pom.xml,src} "$service/"
  node tests/offers-postgres.mjs > "$service/src/test/java/com/financeflow/assistant/proposal/PressConfirmPostgresTest.java"
  # Fib: the same answers through the chat endpoint, with real payments to look up.
  node tests/fib-postgres.mjs > "$service/src/test/java/com/financeflow/assistant/chat/PressFibPostgresTest.java"
  mvn -B -ntp -f "$service/pom.xml" -Dtest=PressConfirmPostgresTest,PressFibPostgresTest "-Dpress.bank=$bank/target/transaction-service-1.0.0-SNAPSHOT.jar" \
    "-Dpress.schema=$(cd ../backend && pwd)/init-db.sql" test
}
assistant_suite > "$tmp/assistant.log" 2>&1 & assistant=$!
touch "$tmp/again.log"
failed=0
wait "$analytics" || failed=1
wait "$months" || failed=1
wait "$auth" || failed=1
wait "$power" || failed=1
wait "$locks" || failed=1
wait "$gateway" || failed=1
wait "$assistant" || failed=1
cat "$tmp/analytics-service.log" "$tmp/months.log" "$tmp/auth-service.log" "$tmp/again.log" "$tmp/power.log" "$tmp/locks.log" "$tmp/gateway.log" "$tmp/assistant.log"
exit "$failed"
