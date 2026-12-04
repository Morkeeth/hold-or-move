# Feedback for Uniswap

Written while building Hold or Move on Uniswap v4 (PositionManager on Sepolia, PoolManager, StateView and quoters on mainnet), 4 to 6 December 2026. Each item is something we hit, with what would have saved time.

## What worked well

- **One call for a whole move.** `modifyLiquidities` with `BURN_POSITION`, `MINT_POSITION` and two `CLOSE_CURRENCY` closes one range and opens another in a single transaction. It worked on the first try from hand-encoded viem calldata.
- **StateView.** Reading price, liquidity and protocol fee by pool id, without a lens contract of our own, kept the agent small.
- **The v4 Quoter returns a gas estimate.** We use it directly as the swap's gas in the cost model.
- **Sepolia deployments match the docs table.** Every address we used had code.

## Where we lost time

1. **The `Swap` event's `fee` includes the protocol fee.** On the mainnet ETH/USDC 0.05% pool every event reports 625 pips, while the pool's LP fee is 500. We only noticed when a cold review compared the two. A fee replay that trusts the event overstates LP income by about 25%. A line in the event docs saying "fee = protocol fee plus LP fee, combined" and the formula would prevent this.
2. **The sign convention of `Swap` amounts changed from v3.** In v4 the amounts are the swapper's deltas: negative is what the swapper paid in. In v3 they are the pool's. We confirmed it from data (the token0 amount was negative on all 2,625 swaps that moved the price down). One sentence in the event docs would settle it.
3. **Action parameters are only defined in Solidity.** Encoding `MINT_POSITION` or `BURN_POSITION` from TypeScript meant reading `Actions.sol` and `CalldataDecoder.sol`. A published table of action codes with ABI parameter types, or a small typed encoder in a viem-friendly package, would make agent builders faster.
4. **`PositionInfo` packing.** Getting a position's ticks from `getPoolAndPositionInfo` requires the bit layout in `PositionInfoLibrary.sol` (ticks at bits 8 and 32, a 25-byte truncated pool id). A view that returns the ticks directly would help agents.
5. **Pool history for fee estimates.** An agent that wants to know what a range would have earned needs swap history. Public RPCs serve roughly one day of logs and refuse older state. A public per-pool endpoint for recent swaps or fee growth by tick would make cost-aware LP agents practical without archive access.
6. **The protocol fee is easy to miss.** It is packed per direction into one `uint24` (12 bits each). A helper or a docs example for unpacking it would help.

## One request

A documented, simple way to quote "close this position and reopen it here" including the swap would let every LP tool show the true cost of a rebalance before the user clicks.
