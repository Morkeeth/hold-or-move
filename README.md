# Hold or Move

![The decision screen: move, $260.90 more than holding after swap and gas](docs/decision.png)

An agent for a Uniswap v4 liquidity position. It tells the owner whether moving the position pays for itself, and holds when it does not.

The bet behind it: agents are better at admin than at finding new trades. Hold or Move does one piece of admin for one position. It checks the position, prices the re-centre, acts only if the move pays, and keeps the record. It also shows what each decision cost to make.

A concentrated position earns fees only while the price is inside its range. When the price leaves, the obvious move is to re-centre. That move has a cost: a swap to fix the token mix, and gas for the transaction. Sometimes the fees it adds are worth it, sometimes not. This agent prices both sides before anything happens.

## What it does

1. **Reads the position.** It reads the range, liquidity and pool price through the v4 PositionManager and StateView.
2. **Prices hold against one move.** The move keeps the same width, centred on today's price. Both ranges are replayed against the last 24 hours of real ETH/USDC swaps on Ethereum mainnet. The swap the move needs is quoted at the position's real size. Gas is estimated for the real transaction.
3. **Decides.** It decides MOVE only if the extra fees, minus the swap and gas, clear a floor the owner sets. Otherwise it decides HOLD and says why.
4. **Asks, then acts.** For a MOVE, the owner signs the exact transaction (EIP-712 over the exact calldata, a cost cap and a deadline). The agent re-prices gas, refuses if the cost now exceeds the cap, sends one PositionManager call that closes the old range and opens the new one, then reports quoted against mined cost.

The screen leads with one number: what the move earns over holding after swap and gas, or what holding keeps.

## Names for the agents (ENS)

Two keys act in a move, and each has an ENS name on Sepolia (ENSv2):

| Name | Resolves to | Role record |
|---|---|---|
| `holdormove-lp.eth` | the agent wallet that sends the move | LP agent. Prices HOLD against one bounded move; sends only moves the orchestrator signed |
| `holdormove-orchestrator.eth` | the key that signs approvals; in this demo it is the owner's own signing key | Orchestrator. Signs or refuses the LP agent's plans for the owner |

The names are in `policy.json`. `npm run keys` drops them when it makes new keys; `EXEC_RPC=<sepolia rpc> node node_modules/tsx/dist/cli.mjs scripts/ens.ts <label>` registers your own pair from your funded agent wallet; it pays rent in ENS's test USDC, which it mints. Before the orchestrator signs, and again before the agent sends, both names are resolved live through the ENS Universal Resolver. The orchestrator signs only for the address the agent's name points to. The agent sends only from that address, and only if the signature comes from the address the orchestrator's name points to. Both checks sit on top of the pinned owner in `policy.json`, so changing a record can block a move but cannot approve one. Each name has its own PermissionedResolver, deployed through the ENS VerifiableFactory (`scripts/ens.ts`). Resolution runs with CCIP-Read off (`src/ens.ts`).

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
- The agent wallet holds the position NFT in this demo. The signature and the ENS names are checked by the agent, not by a contract. The agent wallet owns both names, so in this demo it could re-point the orchestrator's record; the pinned owner check still refuses such a signature.
- The log entry's dollar figure is list price for the measured tokens. A subscription is not billed per call, and the RPC reads are not costed.

## Next, not built

- **The whole portfolio.** Price every position the owner holds and rank the chores, instead of one position at a time.
- **Other Uniswap positions.** v3 positions and v4 pools with hooks.
- **The swap inside the move.** Burn, swap and mint in one transaction. PositionManager has no swap action and Universal Router refuses burns, so this needs a small contract or an EIP-7702 batch.
- **Prediction markets and Hyperliquid.** The same check for a market position or a perp hedge: what acting earns against what it costs.
- **Paid data.** An x402 call for a better quote, shown under "Cost of deciding" beside the model and the gas.

## Prior work, and what is different

From reading each project's code:

- [Mandate](https://github.com/LikemDzokoto/mandate) grades a curator's move against doing nothing, after the move, inside its own hook vault.
- [LPlens](https://github.com/JeanBaptisteDurand/Open_Agent_2026) diagnoses a position and previews a migration, but does not execute it.
- [ALMA](https://github.com/yanisepfl/alma) re-ranges a position once it leaves its range, and [Moai](https://github.com/0xpochita/moai) moves it into a vault. Neither projects the fees a move adds and sets them against the move's full cost, swap included.

This agent prices the move before it happens, nets out gas and a size-true swap quote and holds when the move does not pay. After a move it reconciles the quoted cost against the mined cost.

## Feedback for Uniswap

See [FEEDBACK.md](FEEDBACK.md).
