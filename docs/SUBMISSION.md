# Submission text · ETHGlobal Agentic Markets

Paste each block into the field named above it. Track: Uniswap Foundation, Build with Uniswap.

## Project name

Hold or Move

## Short description

An agent for a Uniswap v4 liquidity position. It moves the range only when the extra fees beat the swap and the gas.

## Description

A concentrated position earns fees only while the price sits inside its range. When the price leaves, the reflex is to re-centre. That move costs a swap and gas, and the fees it adds may not cover them.

Hold or Move prices both sides first. It replays the last day of real ETH/USDC swaps from Ethereum mainnet against the current range and against one re-centred range. It quotes the swap at the position's real size and estimates gas for the real transaction. If the extra fees, minus the swap and the gas, clear the owner's floor, it proposes the move. Otherwise it holds and says which cost decided it.

For a move, the owner signs the exact transaction with a cost cap and a deadline. The agent checks gas again, then sends one call to the v4 PositionManager that closes the old range and opens the new one. Afterwards it shows the quoted cost next to the cost with mined gas.

The screen shows one number: what the move earns over holding, or what holding keeps.

## How it's made

TypeScript and viem, no framework. The fee replay reads v4 PoolManager Swap events for the ETH/USDC 0.05% pool from mainnet, nets out the protocol fee, and averages the real path with its mirror so the day's trend does not decide the answer. The swap quote is the better of the v4 Quoter and v3 QuoterV2, pinned to one block and measured against that pool's own price. The move is one PositionManager modifyLiquidities call with BURN_POSITION, MINT_POSITION and two CLOSE_CURRENCY actions, encoded by hand from Actions.sol. Approval is an EIP-712 signature over the exact calldata. The app is one HTML file served by a small local Node server, and the judge page replays a recorded run with no wallet. Foundry deploys the test tokens and anvil forks Sepolia for local runs. The recorded run on the judge page ran on a Sepolia fork.
