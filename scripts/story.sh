#!/bin/sh
# The whole demo story, end to end: one MOVE, approved and mined, then two HOLDs.
# EXEC_RPC defaults to a local anvil fork of Sepolia. Set EXEC_RPC to a Sepolia RPC for the real run.
set -e
cd "$(dirname "$0")/.."
[ -f dist/cli.mjs ] || ./build.sh
export EXEC_RPC="${EXEC_RPC:-http://127.0.0.1:8545}"
DEP=deployments/sepolia.json; case "$EXEC_RPC" in *127.0.0.1*|*localhost*) DEP=deployments/fork.json;; esac
[ -f "$DEP" ] || node dist/setup.mjs
A=$(node -e "console.log(require('./$DEP').positions[0].tokenId)")
B=$(node -e "console.log(require('./$DEP').positions[1].tokenId)")
echo "== position A #$A"; node dist/cli.mjs decide "$A" | tee /tmp/story-a.txt
ID=$(head -1 /tmp/story-a.txt | awk '{print $2}')
if grep -q AWAITING_APPROVAL /tmp/story-a.txt; then
  echo "== owner approves"; node dist/cli.mjs approve "$ID" | head -1
  echo "== agent executes"; node dist/cli.mjs execute "$ID" | tee /tmp/story-x.txt
  NEW=$(grep '^mined' /tmp/story-x.txt | sed 's/.*#//')
  echo "== check again, new position #$NEW"; node dist/cli.mjs decide "$NEW"
fi
echo "== position B #$B"; node dist/cli.mjs decide "$B"
