#!/bin/sh
# The whole demo story, end to end: decide on two positions; if one says MOVE, approve it, execute it, check again.
# EXEC_RPC defaults to a local anvil fork of Sepolia. Set EXEC_RPC to a Sepolia RPC for the real run.
set -e
cd "$(dirname "$0")/.."
[ -f dist/cli.mjs ] || ./build.sh
export EXEC_RPC="${EXEC_RPC:-http://127.0.0.1:8545}"
DEP=deployments/sepolia.json; case "$EXEC_RPC" in *127.0.0.1*|*localhost*) DEP=deployments/fork.json;; esac
for i in 1 2 3 4 5 6 7 8 9 10; do cast chain-id --rpc-url "$EXEC_RPC" >/dev/null 2>&1 && break; sleep 1; done
# A deployment file from an older fork points at nothing: set up again.
if [ -f "$DEP" ]; then
  T=$(node -e "console.log(require('./$DEP').tWETH)")
  A0=$(node -e "console.log(require('./$DEP').positions[0].tokenId)")
  if [ "$(cast codesize "$T" --rpc-url "$EXEC_RPC")" = "0" ] || ! cast call 0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4 "ownerOf(uint256)(address)" "$A0" --rpc-url "$EXEC_RPC" >/dev/null 2>&1; then
    mv "$DEP" "$DEP.old"   # older fork, or position A already moved: set up fresh
  fi
fi
[ -f "$DEP" ] || node dist/setup.mjs
A=$(node -e "console.log(require('./$DEP').positions[0].tokenId)")
B=$(node -e "console.log(require('./$DEP').positions[1].tokenId)")
T=$(mktemp)
echo "== position A #$A"; node dist/cli.mjs decide "$A" > "$T"; cat "$T"
ID=$(head -1 "$T" | awk '{print $2}')
if head -1 "$T" | grep -q AWAITING_APPROVAL; then
  echo "== owner approves (demo owner key on this machine)"; node dist/cli.mjs approve "$ID" | head -1
  echo "== agent executes"; node dist/cli.mjs execute "$ID" > "$T"; cat "$T"
  NEW=$(grep '^mined' "$T" | sed 's/.*#//')
  echo "== check again, new position #$NEW"; node dist/cli.mjs decide "$NEW"
fi
echo "== position B #$B"; node dist/cli.mjs decide "$B"
rm -f "$T"
