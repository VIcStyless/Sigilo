#!/bin/sh
# Every way into an account, two phones that play a whole match, and then the published build. Needs `npm run models` once.
# Usage: sh e2e/web.sh <folder for the pictures>. CPU=1 where there is no graphics card.
set -e
cd "$(dirname "$0")/.."
OUT="$(mkdir -p "${1:-shots/web}" && cd "${1:-shots/web}" && pwd)"
DATA_DIR="$(mktemp -d)" PORT=8787 HOST=127.0.0.1 PUBLIC_URL=http://localhost:5199 SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_USER=sigilo@example.com SMTP_PASS=local node --disable-warning=ExperimentalWarning apps/server/src/main.ts & SERVER=$!
(cd apps/mobile && exec node node_modules/vite/bin/vite.js --port 5199 --strictPort) & VITE=$!
trap 'kill $SERVER $VITE' EXIT
for i in $(seq 60); do curl -sf -o /dev/null localhost:5199 && break; sleep 0.5; done
node --disable-warning=ExperimentalWarning e2e/account.mjs "$OUT/account"
node e2e/play.mjs "$OUT/play"
node e2e/gpu.mjs "$OUT/gpu"
(cd apps/mobile && WEB=1 npx vite build) && (cd apps/server && npm run build)
node e2e/prod.mjs "$OUT/prod"
