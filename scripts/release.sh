#!/bin/sh
# Publishes a version: sh scripts/release.sh 0.9.1 notes.md
# The Android app is built and signed on this computer, so its key never leaves it. GitHub builds the iPhone one and
# adds it to the release by itself (.github/workflows/release.yml). The server goes last: it is what tells the
# apps that there is something new to download.
# Needs JAVA_HOME (21), ANDROID_HOME, the key described in apps/mobile/android/app/build.gradle, gh and fly.
set -e
cd "$(dirname "$0")/.."
V="$1"; NOTES="$2"
echo "$V" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' && [ -f "$NOTES" ] || { echo "Usage: sh scripts/release.sh 1.2.3 notes.md"; exit 1; }
[ -z "$(git status --porcelain)" ] && [ "$(git branch --show-current)" = main ] || { echo "Commit everything on main first"; exit 1; }
for f in package.json apps/*/package.json packages/*/package.json; do node -e 'const fs = require("fs"), [f, v] = process.argv.slice(1); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/"version": "[^"]*"/, `"version": "${v}"`))' "$f" "$V"; done
git diff --quiet || git commit -qam "Sigilo $V"
sh scripts/droid.sh release
OUT="$(mktemp -d)"; cp apps/mobile/android/app/build/outputs/apk/release/app-release.apk "$OUT/Sigilo.apk"
"$(ls -d "$ANDROID_HOME"/build-tools/* | tail -1)/apksigner" verify --print-certs "$OUT/Sigilo.apk" | grep SHA-256
(cd "$OUT" && sha256sum Sigilo.apk > SHA256SUMS.txt)
git tag "v$V"; git push -q origin main "v$V"
gh release create "v$V" "$OUT/Sigilo.apk" "$OUT/SHA256SUMS.txt" --title "Sigilo $V" --notes-file "$NOTES"
fly deploy --ha=false --yes --build-arg APP_VERSION="$V"
