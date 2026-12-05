#!/bin/sh
# Build the static judge page: the four screens playing the recorded run, no server and no wallet.
# Output: out/judge/ (index.html + demo.json). Deploy that folder to any static host.
set -e
cd "$(dirname "$0")/.."
[ -f web/demo.json ] || { echo "no web/demo.json: run scripts/freeze.mjs first"; exit 1; }
rm -rf out/judge; mkdir -p out/judge
cp web/index.html web/demo.json out/judge/
echo "out/judge: $(ls out/judge | tr '\n' ' ')"
