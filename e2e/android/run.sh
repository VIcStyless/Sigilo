#!/bin/sh
# Plays a match in the Android emulator that is running, with the test build ready (sh scripts/droid.sh).
# Usage: sh e2e/android/run.sh <folder for the pictures>
set -e
cd "$(dirname "$0")/../.."
OUT="${1:-shots/android}"; mkdir -p "$OUT"
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
DATA_DIR="$(mktemp -d)" PORT=8787 HOST=127.0.0.1 PUBLIC_URL=http://localhost:8787 node --disable-warning=ExperimentalWarning apps/server/src/main.ts & SERVER=$!
trap 'kill $SERVER' EXIT
sleep 2
node e2e/android/account.ts "$OUT"
node e2e/android/match.ts "$OUT"
node e2e/android/senses.ts "$OUT"
