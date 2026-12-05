#!/bin/sh
# Check one position on a timer and stop at the first MOVE. Every check is kept as a receipt.
# Usage: scripts/watch.sh <tokenId> [minutes between checks, default 10] [max hours, default 8]
# Exits 0 at the first MOVE, 1 when the time runs out or the move cannot be sent.
cd "$(dirname "$0")/.."
ID="$1"; MIN="${2:-10}"; END=$(( $(date +%s) + ${3:-8} * 3600 ))
[ -n "$ID" ] || { echo "usage: scripts/watch.sh <tokenId> [minutes]"; exit 2; }
while [ "$(date +%s)" -lt "$END" ]; do
  OUT=$(node dist/cli.mjs decide "$ID" 2>&1) || { echo "$(date +%H:%M) check failed: $(echo "$OUT" | tail -1)"; sleep $((MIN * 60)); continue; }
  echo "$(date +%H:%M) $(echo "$OUT" | sed -n 1p)  |  $(echo "$OUT" | sed -n 2p)"
  echo "$OUT" | head -1 | grep -q AWAITING_APPROVAL && { echo "MOVE: open the app to approve."; exit 0; }
  echo "$OUT" | grep -q "failed a dry run" && { echo "the move cannot be sent on this chain; stopping"; exit 1; }
  sleep $((MIN * 60))
done
echo "no MOVE before the time ran out"; exit 1
