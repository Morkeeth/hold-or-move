# AGENTS.md

Hold or Move is an agent for one Uniswap v4 liquidity position. It prices a re-centre against holding and moves only if the extra fees beat the swap and the gas. When `policy.json` names its two ENS names, it resolves both before it signs and before it sends, and refuses on any mismatch.

## Run

- Demo, no install: `python3 -m http.server -d web 8000`, then open http://localhost:8000. Live copy: https://morkeeth.github.io/hold-or-move/
- Tests on Node 20 or later: `npm install && npm test` (21 tests, no network).
- Build: `npm run build` bundles `src/` into `dist/` and the page's ENS check into `web/ens.js`.
- Full local run on a Sepolia fork: see "Run it" in README.md. Needs Foundry.

## Where things are

| Path | What |
|---|---|
| `src/decide.ts` | The verdict. One pure function, no model output on the money path |
| `src/agent.ts` | Decide, approve, execute, reconcile |
| `src/identity.ts` | The ENS match check. Shared by the agent and the demo page |
| `src/ens.ts`, `src/web-ens.ts` | ENS resolution for Node and for the browser |
| `src/chain.ts`, `src/replay.ts`, `src/market.ts` | Uniswap v4 reads, the 24-hour fee replay, swap quotes |
| `web/demo.json` | The saved Sepolia run of 6 Dec 2026. Move A and Move B tx hashes are in it |
| `deployments/ens-sepolia.json` | The two names, their addresses and resolvers |

## Do not touch

- `web/demo.json` and `receipts/demo-*.json`. They are the recorded run. Re-record with `scripts/sepolia.sh`, never by hand.
- `policy.json` owner and names, unless you also run `npm run keys` and register your own names.
- `secrets/`. Git-ignored local keys. Never commit them.
- Mainnet. This repo sends transactions on Sepolia or a local fork only.

## Proof

Sepolia tx links, ENS names and the follow-up hold are in the Proof table at the top of README.md.
