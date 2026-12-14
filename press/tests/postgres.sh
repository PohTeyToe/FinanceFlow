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
