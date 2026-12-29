#!/bin/sh
# Plays a match in the iPhone simulator, from a Mac with the test build ready (sh scripts/apple.sh) and XcodeGen.
# Usage: sh e2e/ios/run.sh <folder for the pictures>. CPU=1 where the graphics card is not a real one, as in GitHub's
# machines: drawing the 3D map there brings the whole simulator down, so the match is played without it.
set -e
cd "$(dirname "$0")/../.."
OUT="${1:-shots/ios}"; mkdir -p "$OUT"
APP=apps/mobile/ios/App/build/Build/Products/Debug-iphonesimulator/App.app
[ -z "$CPU" ] || node -e 'const fs = require("fs"), f = process.argv[1], x = fs.readFileSync(f, "utf8"); if (!x.includes("noGl")) fs.writeFileSync(f, x.replace("<head>", "<head><script>const noGl = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...x) { return /webgl/.test(k) ? null : noGl.call(this, k, ...x); };</script>"))' "$APP/public/index.html"
export UDID="${UDID:-$(xcrun simctl list devices available -j | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices, k = Object.keys(d).filter((x) => /iOS/.test(x) && d[x].some((y) => /^iPhone/.test(y.name))).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1); console.log(d[k].find((y) => /^iPhone/.test(y.name)).udid)')}"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b | tail -1
(cd e2e/ios/hand && xcodegen -q && xcodebuild -quiet build-for-testing -project Hand.xcodeproj -scheme Hand -destination "id=$UDID" -derivedDataPath build)
DATA_DIR="$(mktemp -d)" PORT=8786 HOST=127.0.0.1 PUBLIC_URL=http://localhost:8787 node --disable-warning=ExperimentalWarning apps/server/src/main.ts & SERVER=$!
trap 'kill $SERVER' EXIT
sleep 2
node e2e/ios/match.ts "$OUT" "$APP" "$(ls e2e/ios/hand/build/Build/Products/*.xctestrun)"
