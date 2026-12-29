#!/bin/sh
# Builds the Android app. `sh scripts/droid.sh` makes a test build that talks to a server on this computer;
# `sh scripts/droid.sh release` makes the one for everybody. Needs JAVA_HOME (21) and ANDROID_HOME.
set -e
cd "$(dirname "$0")/../apps/mobile"
if [ "$1" = release ]; then NATIVE=1 npx vite build; else VITE_SERVER="${VITE_SERVER:-http://localhost:8787}" NATIVE=1 npx vite build; fi
npx cap sync android
cd android
nice -n 15 ./gradlew --console=plain --max-workers="${WORKERS:-2}" $([ "$1" = release ] && echo ":app:assembleRelease ${BUNDLE:+:app:bundleRelease}" || echo ":sigilo-tracker:testDebugUnitTest :app:assembleDebug")
ls -la app/build/outputs/apk/*/*.apk
