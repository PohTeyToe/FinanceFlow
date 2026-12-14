#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm run engine
npm test
bash tests/postgres.sh
npm run build
node --test tests/offline.check.mjs
npm run browser
