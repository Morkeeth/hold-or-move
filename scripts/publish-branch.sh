#!/bin/sh
# Build the branch that goes public: today's tracked files as one commit, no build history.
# Usage: scripts/publish-branch.sh    then (Oscar's click): git push <remote> public:main
set -e
cd "$(dirname "$0")/.."
TREE=$(git write-tree)
[ -z "$(git status --porcelain)" ] || { echo "commit or stash changes first"; exit 1; }
TREE=$(git rev-parse HEAD^{tree})
C=$(printf 'Hold or Move\n\nAn agent for a Uniswap v4 liquidity position that moves the range only when the extra fees beat the swap and the gas.\n' | GIT_AUTHOR_NAME=morkeeth GIT_AUTHOR_EMAIL=morkeeth@users.noreply.github.com GIT_COMMITTER_NAME=morkeeth GIT_COMMITTER_EMAIL=morkeeth@users.noreply.github.com git commit-tree "$TREE")
git branch -f public "$C"
echo "public -> $C (one commit, tree of $(git rev-parse --short HEAD))"
