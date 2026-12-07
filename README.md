# Hold or Move

An agent for one Uniswap v4 liquidity position. When the price leaves the range, it prices the re-centre against holding. It moves only if the extra fees beat the swap and the gas. Otherwise it holds and says which cost decided it.

On Sepolia on 6 Dec 2026 it moved two positions, and the next check on each said hold.

Where it goes: one admin agent for a whole onchain portfolio, quiet until a chore pays. The pitch, with what is built and what is not: [docs/PITCH.md](docs/PITCH.md).

## Proof

| What | Link |
|---|---|
| Live demo (resolves both ENS names in your browser) | https://morkeeth.github.io/hold-or-move/ |
| The refusal, live | https://morkeeth.github.io/hold-or-move/#wrong |
| Video, on the ETHGlobal showcase page (ENS part at 1:05) | https://ethglobal.com/showcase/hold-or-move-xf62z |
| Move A, $20,000 position | [Sepolia tx 0x0479…939e](https://sepolia.etherscan.io/tx/0x0479d7d0c66a78652b08a71e5043c2df9987f7e4bd9c80cf22a9369e204e939e) |
| Move B, $5,000 position | [Sepolia tx 0xd00a…7d7c](https://sepolia.etherscan.io/tx/0xd00a0fbdce33de88a1fb0dec8d3e676d582666c5729a2008b38dc404fd167d7c) |
| ENS names (Sepolia, ENSv2) | [holdormove-lp.eth](https://sepolia.app.ens.domains/holdormove-lp.eth) · [holdormove-orchestrator.eth](https://sepolia.app.ens.domains/holdormove-orchestrator.eth) |
| Check after the move | Position A2 said HOLD: moving again would lose $0.68 (`web/demo.json`) |

Dollar figures carry one of three labels. **Projected** is the 24-hour fee replay. **Quoted** is the cost priced before sending. **Mined** is the cost with the gas the transaction really used.

| Move | Projected net gain over holding, after costs | Cost quoted | Cost mined |
|---|---|---|---|
| A, $20,000 | $260.90 | $10.21 | $10.10 |
| B, $5,000 | $9.09 | $2.30 | $2.21 |

The swap is priced on mainnet and not executed on Sepolia, so the mined cost is the gas the move used, plus the quoted swap and its estimated gas.

## Try it in one command

```sh
python3 -m http.server -d web 8000      # then open http://localhost:8000
```

No install and no wallet. The page plays the saved Sepolia run and resolves both ENS names live on Sepolia. Tests on Node 20 or later: `npm install && npm test`. The full local run is under [Run it](#run-it).

## Example

Say you hold $20,000 of ETH/USDC in a v4 range. ETH falls below it overnight. The position earns nothing, and you have to guess whether re-centring is worth a swap and gas.

With Hold or Move, the agent has already priced it. The screen says "Move, +$260.90, more than holding, after swap and gas" for the next 24 hours. That figure is projected. You sign one transaction with a cost cap. The agent checks gas again, checks both ENS names, and sends. A minute later it checks the new position and says hold.

## For judges

| Criterion | Where it is met |
|---|---|
| Uniswap: a real part of the stack | v4 PositionManager `modifyLiquidities` moves the position in one call (`src/chain.ts`, `moveCalldata`). Table under [Where Uniswap is used](#where-uniswap-is-used) |
| Uniswap: public repo, README points to the integration | This repo, MIT. Integration table below |
| Uniswap: developer feedback | [FEEDBACK.md](FEEDBACK.md) |
| ENS: obvious how ENS improves identity | The agent refuses to sign or send if either name points to another key or carries the wrong role record (`src/identity.ts`, used by `src/agent.ts` and the demo page) |
| ENS: names registered and resolving | `holdormove-lp.eth` and `holdormove-orchestrator.eth` on Sepolia ENSv2, each with its own PermissionedResolver (`deployments/ens-sepolia.json`). Mainnet: not registered |
| ENS: functional demo, no hard-coded values | The demo page resolves address, resolver and role record through the Universal Resolver on every load, and reads the sender of Move A from the chain (`src/web-ens.ts`) |
| ENS: a working live demo link | https://morkeeth.github.io/hold-or-move/ |
| Tests | `npm test`: 21 tests, including 6 for the ENS refusal (`test/identity.test.ts`) |

![The decision screen: move, $260.90 more than holding after swap and gas, projected over 24 hours](docs/decision.png)

I think agents are better at admin than at finding new trades. Hold or Move does one piece of admin for one position. It checks the position, prices the re-centre, acts only if the move pays, and keeps the record. It also shows what each decision cost to make.

## What it does

1. **Reads the position.** It reads the range, liquidity and pool price through the v4 PositionManager and StateView.
2. **Prices hold against one move.** The move keeps the same width, centred on today's price. Both ranges are replayed against the last 24 hours of real ETH/USDC swaps on Ethereum mainnet. The swap the move needs is quoted at the position's real size. Gas is estimated for the real transaction.
3. **Decides.** It decides MOVE only if the extra fees, minus the swap and gas, clear a floor the owner sets. Otherwise it decides HOLD and says why.
4. **Asks, then acts.** For a MOVE, the owner signs the exact transaction (EIP-712 over the exact calldata, a cost cap and a deadline). The agent re-prices gas, refuses if the cost now exceeds the cap, sends one PositionManager call that closes the old range and opens the new one, then reports quoted against mined cost.

The screen shows one number first: how much more the move earns than holding, after swap and gas, or what holding keeps.

## Names for the agents (ENS)

Two keys act in a move, and each has an ENS name on Sepolia (ENSv2):

| Name | Resolves to | Role record |
|---|---|---|
| `holdormove-lp.eth` | the agent wallet that sends the move | LP agent. Prices HOLD against one bounded move; sends only moves the orchestrator signed |
| `holdormove-orchestrator.eth` | the key that signs approvals; in this demo it is the owner's own signing key | Orchestrator. Signs or refuses the LP agent's plans for the owner |

The names are in `policy.json`. `npm run keys` drops them when it makes new keys; `EXEC_RPC=<sepolia rpc> node node_modules/tsx/dist/cli.mjs scripts/ens.ts <label>` registers your own pair from your funded agent wallet; it pays rent in ENS's test USDC, which it mints. Before the orchestrator signs, and again before the agent sends, both names are resolved live through the ENS Universal Resolver. The orchestrator signs only for the address the agent's name points to. The agent sends only from that address, and only if the signature comes from the address the orchestrator's name points to. Each name's `role` record must start with its role, "LP agent" or "Orchestrator", or the move is refused. Both checks sit on top of the pinned owner in `policy.json`, so changing a record can block a move but cannot approve one. Each name has its own PermissionedResolver, deployed through the ENS VerifiableFactory (`scripts/ens.ts`). Resolution runs with CCIP-Read off (`src/ens.ts`).

## What deciding costs

After the verdict, a model writes the owner a two-sentence log entry: what was checked, why the verdict came out that way, and the one figure to watch. It runs after the decision is saved and adds two fields only. It cannot change the verdict, the plan or the signed transaction (`src/llm.ts`, `test/llm.test.ts`).

Each record keeps the model's tokens in and out, the reasoning tokens when the CLI reports them, and the list price of those tokens, read from the Claude Code CLI usage fields for that one call. The tokens in include the CLI's own fixed prompt. On the recorded Sepolia run (6 Dec) the four notes took 882 to 906 tokens in and 164 to 575 out, up to 379 of them reasoning, $0.005 to $0.009 each at list price. The move's estimated gas on the same checks was $0.68 to $1.13. The saved run is `web/demo.json`.

No data is bought. Every input is a public RPC read, and no x402 payment is made. The screen shows the model and the data under "Cost of deciding", with the move's gas beside them for scale.

## Where Uniswap is used

| Uniswap part | What it does here | Code |
|---|---|---|
| v4 PositionManager `modifyLiquidities` | Mint, and the move: `BURN_POSITION`, `MINT_POSITION`, `CLOSE_CURRENCY` x2 in one call | `src/chain.ts` (`moveCalldata`, `mintCalldata`) |
| v4 PositionManager views | Position range from the packed `PositionInfo`, liquidity, owner | `src/chain.ts` (`readPosition`) |
| v4 StateView | Pool price on Sepolia and on mainnet, protocol fee | `src/chain.ts`, `src/market.ts`, `src/replay.ts` |
| v4 PoolManager `Swap` events (mainnet) | The 24-hour fee replay | `src/replay.ts` |
| v4 Quoter and v3 QuoterV2 (mainnet) | Size-true swap quote, best of the two deepest ETH/USDC pools, pinned to one block | `src/market.ts` (`quoteBest`) |
| v4 PoolManager `initialize`, Permit2 | Demo pool and approvals on Sepolia | `scripts/setup.ts` |

No hook, no vault and no new pool are needed. It works on a position that already exists.

## Run it

Requirements: Node 20+, Foundry (`anvil`, `forge`, `cast`). Optional: the Claude Code CLI for the log entry; without it, or with `LLM=off`, the record says "not measured".

```sh
npm install                          # viem, plus tsx and esbuild for building
npm run keys                         # two local test keys in secrets/, owner written to policy.json
forge build                          # test token for the demo pool
npm run build                        # bundle the TypeScript into dist/
anvil --fork-url https://ethereum-sepolia-rpc.publicnode.com --chain-id 11155111 &
./scripts/story.sh                   # setup, then decide, approve, execute, decide again
node dist/server.mjs                 # the app at http://localhost:4173
```

If mainnet gas is very high, every position says HOLD and the story stops there. To see the full path on a fork anyway (MOVE, approve, execute, check again): `GAS_GWEI_OVERRIDE=2 ./scripts/story.sh`. Setup places position A above the last day's largest price swing, so holding it earns nothing.

Tests: `npm test`.

### Details

Settings, all optional:

| Variable | Default | What it sets |
|---|---|---|
| `EXEC_RPC` | `http://127.0.0.1:8545` | The chain the agent acts on: your anvil fork, or a Sepolia RPC |
| `MAINNET_RPC` | publicnode | Where the swaps, quotes and gas price are read |
| `PORT` | `4173` | The app's port |
| `LLM` | on | `off` skips the log entry; the record says "not measured" |
| `LLM_MODEL` | `claude-sonnet-5-5` | The model that writes the log entry, through the `claude` CLI |
| `GAS_GWEI_OVERRIDE` | none | Fork only. Prices gas by hand so you can see a MOVE; the saved record and the screen say so |

Another anvil port: `anvil --port 8546 ...`, then `EXEC_RPC=http://127.0.0.1:8546 ./scripts/story.sh`.

`npm run keys` writes your new owner address into `policy.json`, so git shows it as changed. That is expected.

The keys are git-ignored. On a fork, anvil funds the agent wallet. On Sepolia, the agent wallet needs about 0.05 Sepolia ETH from a faucet; set `EXEC_RPC` to a Sepolia RPC. A fork of the public Sepolia RPC only serves recent state, so start a fresh `anvil` before each run.

The Sepolia run is one command: `scripts/sepolia.sh`. It waits until the agent wallet holds 0.02 Sepolia ETH, then sets up, decides, and finishes the move the first time A says MOVE. It freezes the run into `web/demo.json`. In the saved run of 6 Dec, B also said MOVE; it was approved and sent with `cli approve` and `cli execute`. A public RPC node lagged right after both moves. A's record first showed an empty new range; a one-off script re-read it from the chain after the run and marked it `rangeRereadAt`. B was sent by the build of that hour, which saved only the hash and the send time, so B's record has no names resolved at send time and no cost check value; `cli resume` then finished its reconcile. The current `execute()` saves those fields with the hash and retries the read.

To check one position on a timer and stop at the first MOVE: `scripts/watch.sh <tokenId> [minutes]`. Every check is saved and shows in the app's Checks list.

Owner settings live in `policy.json`: the owner address, the smallest net gain worth a move, and the horizon.

## How the numbers are made

- **Fees.** Every `Swap` on the mainnet ETH/USDC 0.05% v4 pool in the last 7,200 blocks (about 24 hours; public RPCs serve about this much history). Each swap's tick is kept as an offset from the window's start and replayed from today's price, once as it happened and once mirrored. The two are averaged, so the projection keeps the day's volatility and volume without betting that its trend repeats. A range earns a swap's LP fee in proportion to its share of active liquidity while the price is inside it. The LP fee excludes the protocol's cut, which this pool charges (125 pips of the 625 in each `Swap` event).
- **Swap.** The amount that brings the token mix to the new range's ratio, quoted at one mainnet block on the v4 and v3 ETH/USDC 0.05% pools. The better quote is used, and its cost is measured against that pool's own price at the same block.
- **Gas.** `eth_estimateGas` for the real move on the execution chain, plus the quoter's gas figure for the swap, at the live mainnet gas price.

## Limits, stated plainly

- The projection assumes the next 24 hours are as volatile and as busy as the last 24. It is a replay, not a forecast.
- Fee share uses each swap's reported active liquidity, even when a swap crossed ticks with different liquidity on the way.
- On Sepolia the swap is priced on mainnet, not executed. The agent wallet's own test tokens stand in for it, and each saved record notes the top-up.
- It compares fees, not price exposure. The two ranges hold different amounts of ETH, so their value moves differently with the price. That difference is not in the number.
- The swap is quoted once, at decision time, and is not re-quoted at send time. The cost cap re-checks gas only.
- It is built for ETH/USDC. It refuses pools whose tokens are not 18 and 6 decimals, but does not check token identity.
- The demo owner key sits on the same machine. In use, the owner signs on their own device.
- The agent wallet holds the position NFT in this demo. The signature and the ENS names are checked by the agent, not by a contract. The agent wallet owns both names, so in this demo it could re-point either record or rewrite a role. The pinned owner check still refuses a signature from any other key. In use, the owner would hold the orchestrator's name.
- The log entry's dollar figure is list price for the measured tokens. A subscription is not billed per call, and the RPC reads are not costed.

## Roadmap

Where this goes: one admin agent for a whole onchain portfolio. It prices each chore against doing nothing and acts only when the chore pays. Status is **built**, **next** or **idea**.

| # | Item | Status | Exists today | Needs |
|---|---|---|---|---|
| 1 | Swap inside the move | next | The one-call move and a size-true swap quote | A small contract or an EIP-7702 batch. PositionManager has no swap action and Universal Router refuses burns |
| 2 | Every v4 position in a wallet, then the whole portfolio | next | The check for one position (`src/agent.ts`) | Find a wallet's positions, then rank the chores by net gain |
| 3 | Weekend and onchain stocks | idea | The hold-or-move test | Positions in tokenized stock pools move while stock markets are closed. The same test with weekend volume, from the Base weekends check |
| 4 | Prediction market and Hyperliquid positions | idea | The decide step (`src/decide.ts`) takes any gain and cost | A pricing step for each venue |
| 5 | Agents that find each other by ENS name and role | built for two | The agent and the orchestrator check each other's name, key and role before every move (`src/identity.ts`) | Discovery by role across more agents, for example subnames under one parent name |
| 6 | Governed accounts that reject on chain | idea | Every refusal today happens in the agent, off chain | Send the move through a governed account, for example ParticleCS Bloxchain, so a refusal is a chain record |
| 7 | Cost of deciding with paid data | built without payment | Model tokens and gas shown beside each verdict | An x402 call for a better quote, priced in the same panel |

## Prior work, and what is different

From reading each project's code:

- [Mandate](https://github.com/LikemDzokoto/mandate) grades a curator's move against doing nothing, after the move, inside its own hook vault.
- [LPlens](https://github.com/JeanBaptisteDurand/Open_Agent_2026) diagnoses a position and previews a migration, but does not execute it.
- [ALMA](https://github.com/yanisepfl/alma) re-ranges a position once it leaves its range, and [Moai](https://github.com/0xpochita/moai) moves it into a vault. Neither projects the fees a move adds and sets them against the move's full cost, swap included.

This agent prices the move before it happens, nets out gas and a size-true swap quote and holds when the move does not pay. After a move it reconciles the quoted cost against the mined cost.

## Feedback for Uniswap

See [FEEDBACK.md](FEEDBACK.md).
