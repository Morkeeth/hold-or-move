#!/bin/sh
# Build the static demo page: the four screens playing the recorded run, no server and no wallet.
# Output: out/demo/ (index.html + demo.json). Deploy that folder to any static host.
set -e
cd "$(dirname "$0")/.."
[ -f web/demo.json ] || { echo "no web/demo.json: run scripts/freeze.mjs first"; exit 1; }
rm -rf out/demo; mkdir -p out/demo
cp web/index.html web/demo.json out/demo/
echo "out/demo: $(ls out/demo | tr '\n' ' ')"
