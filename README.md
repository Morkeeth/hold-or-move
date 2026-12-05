# Hold or Move

![The decision screen: move, $124.05 more than holding after swap and gas](docs/decision.png)

An agent for a Uniswap v4 liquidity position. It tells the owner whether moving the position pays for itself, and holds when it does not.

A concentrated position earns fees only while the price is inside its range. When the price leaves, the obvious move is to re-centre. That move has a cost: a swap to fix the token mix, and gas for the transaction. Sometimes the fees it adds are worth it, sometimes not. This agent prices both sides before anything happens.

## What it does

1. **Reads the position.** It reads the range, liquidity and pool price through the v4 PositionManager and StateView.
2. **Prices hold against one move.** The move keeps the same width, centred on today's price. Both ranges are replayed against the last 24 hours of real ETH/USDC swaps on Ethereum mainnet. The swap the move needs is quoted at the position's real size. Gas is estimated for the real transaction.
3. **Decides.** It decides MOVE only if the extra fees, minus the swap and gas, clear a floor the owner sets. Otherwise it decides HOLD and says which cost decided it.
4. **Asks, then acts.** For a MOVE, the owner signs the exact transaction (EIP-712 over the exact calldata, a cost cap and a deadline). The agent re-prices gas, refuses if the cost now exceeds the cap, sends one PositionManager call that closes the old range and opens the new one, then reports quoted against mined cost.

The screen leads with one number: what the move earns over holding after swap and gas, or what holding keeps.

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

Requirements: Node 20+, Foundry (`anvil`, `forge`, `cast`).

```sh
npm install                          # viem, plus tsx and esbuild for building
npm run keys                         # two local test keys in secrets/, owner written to policy.json
forge build                          # test token for the demo pool
npm run build                        # bundle the TypeScript into dist/
anvil --fork-url https://ethereum-sepolia-rpc.publicnode.com --chain-id 11155111 &
./scripts/story.sh                   # setup, then decide, approve, execute, decide again
node dist/server.mjs                 # the four screens at http://localhost:4173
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
| `GAS_GWEI_OVERRIDE` | none | Fork only. Prices gas by hand so you can see a MOVE; the saved record and the screen say so |

Another anvil port: `anvil --port 8546 ...`, then `EXEC_RPC=http://127.0.0.1:8546 ./scripts/story.sh`.

`npm run keys` writes your new owner address into `policy.json`, so git shows it as changed. That is expected.

The keys are git-ignored. On a fork, anvil funds the agent wallet. On Sepolia, the agent wallet needs about 0.05 Sepolia ETH from a faucet; set `EXEC_RPC` to a Sepolia RPC. A fork of the public Sepolia RPC only serves recent state, so start a fresh `anvil` before each run.

The Sepolia run is one command: `scripts/sepolia.sh`. It waits until the agent wallet holds 0.02 Sepolia ETH, then sets up, decides, and finishes the move the first time A says MOVE. It freezes the run into `web/demo.json`.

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
- The agent wallet holds the position NFT in this demo. The signature is checked by the agent, not by a contract.

## Prior work, and what is different

From reading each project's code:


- [Mandate](https://github.com/LikemDzokoto/mandate) grades a curator's move against doing nothing, after the move, inside its own hook vault.
- [LPlens](https://github.com/JeanBaptisteDurand/Open_Agent_2026) diagnoses a position and previews a migration, but does not execute it.
- [ALMA](https://github.com/yanisepfl/alma) re-ranges a position once it leaves its range, and [Moai](https://github.com/0xpochita/moai) moves it into a vault. Neither projects the fees a move adds and sets them against the move's full cost, swap included.

This agent prices the move before it happens, nets out gas and a size-true swap quote and holds when the move does not pay. After a move it reconciles the quoted cost against the mined cost.

## Feedback for Uniswap

See [FEEDBACK.md](FEEDBACK.md).
