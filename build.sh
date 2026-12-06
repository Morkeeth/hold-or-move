#!/bin/sh
# Bundle each entry point into one file. Loading viem's many small files from a slow disk takes minutes;
# one bundled file loads in under a second.
set -e
cd "$(dirname "$0")"
ES=node_modules/esbuild/bin/esbuild
for e in src/cli.ts src/server.ts scripts/setup.ts; do
  n=$(basename "$e" .ts)
  "$ES" "$e" --bundle --platform=node --format=esm --target=node20 --outfile="dist/$n.mjs" \
    --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);" --log-level=warning
done
echo built: dist/*.mjs
# The demo page's live ENS check, for the browser. Committed to web/ so GitHub Pages serves it with no build step.
"$ES" src/web-ens.ts --bundle --platform=browser --format=esm --target=es2020 --minify --outfile=web/ens.js --log-level=warning
echo built: web/ens.js
