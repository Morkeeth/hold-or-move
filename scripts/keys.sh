#!/bin/sh
# Make the two local test keys (agent and owner) and point policy.json at the new owner.
# Keys go to secrets/, which git ignores. Use them on testnets only.
set -e
cd "$(dirname "$0")/.."
mkdir -p secrets && chmod 700 secrets
for who in agent owner; do
  if [ ! -s "secrets/$who.json" ]; then
    cast wallet new --json > "secrets/$who.json.tmp" && chmod 600 "secrets/$who.json.tmp"
    node -e "if(!JSON.parse(require('fs').readFileSync('secrets/$who.json.tmp','utf8'))[0].private_key)process.exit(1)" && mv "secrets/$who.json.tmp" "secrets/$who.json"
  fi
done
OWNER=$(node -e "console.log(require('./secrets/owner.json')[0].address)")
# New keys: the ENS names in policy.json point at someone else's keys, so drop them (scripts/ens.ts makes your own).
node -e "const f='policy.json',fs=require('fs'),p=JSON.parse(fs.readFileSync(f));if(p.owner!=='$OWNER'){delete p.agentName;delete p.orchestratorName}p.owner='$OWNER';fs.writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
echo "agent $(node -e "console.log(require('./secrets/agent.json')[0].address)")  (fund this one with a little Sepolia ETH)"
echo "owner $OWNER  (signs approvals; needs no funds)"
