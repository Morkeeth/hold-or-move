#!/bin/sh
# The Sepolia run, in one command. Waits until the agent wallet holds Sepolia ETH, then:
# setup, decide on A and B; if A says MOVE: approve, execute, check again.
# If A says HOLD (gas too high), it checks A every 10 minutes and finishes the move the first time it says MOVE.
# Ends by freezing the run into web/demo.json for the judge page.
# Usage: scripts/sepolia.sh            (SEPOLIA_RPC overrides the public RPC)
set -e
cd "$(dirname "$0")/.."
[ -f dist/cli.mjs ] || ./build.sh
export EXEC_RPC="${SEPOLIA_RPC:-https://ethereum-sepolia-rpc.publicnode.com}"
unset GAS_GWEI_OVERRIDE
export SETUP_TAG="${SETUP_TAG:-$(date +%s)}" # fresh test tokens and pool for this run
AGENT=$(node -e "console.log(JSON.parse(require('fs').readFileSync('secrets/agent.json','utf8'))[0].address)")
MIN=20000000000000000 # 0.02 ETH
echo "$(date +%H:%M) waiting for Sepolia ETH on $AGENT"
while :; do
  B=$(cast balance "$AGENT" --rpc-url "$EXEC_RPC" 2>/dev/null || echo 0)
  [ "$(node -e "console.log(BigInt('$B') >= $MIN ? 1 : 0)")" = 1 ] && break
  sleep 60
done
echo "$(date +%H:%M) funded: $(cast from-wei "$B") ETH"
mkdir -p receipts/archive; mv receipts/*.json receipts/archive/ 2>/dev/null || true
./scripts/story.sh
A=$(node -e "console.log(require('./deployments/sepolia.json').positions[0].tokenId)")
MOVED=$(node -e "const fs=require('fs');console.log(fs.readdirSync('receipts').filter(f=>f.endsWith('-$A.json')).some(f=>JSON.parse(fs.readFileSync('receipts/'+f,'utf8')).status==='MINED')?1:0)")
if [ "$MOVED" != 1 ]; then
  echo "$(date +%H:%M) A held on gas; checking every 10 minutes until it says MOVE"
  if ./scripts/watch.sh "$A" 10 8; then
  ID=$(ls receipts/*-"$A".json | sort | tail -1 | xargs basename | sed 's/.json$//')
  node dist/cli.mjs approve "$ID" | head -1
  node dist/cli.mjs execute "$ID" | tee /tmp/hom-exec.txt
  NEW=$(grep '^mined' /tmp/hom-exec.txt | sed 's/.*#//')
  node dist/cli.mjs decide "$NEW"
  else echo "$(date +%H:%M) no MOVE within 8 hours; freezing the HOLD run as it is"; fi
fi
node scripts/freeze.mjs sepolia
echo "$(date +%H:%M) done. Judge page data: web/demo.json"
