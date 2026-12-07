# Hold or Move: the pitch

## One sentence

Hold or Move is an agent that does the admin on your onchain positions: it checks each one, prices the chore against doing nothing, and acts only when acting pays.

## The user story, today

You hold $20,000 of ETH/USDC as Uniswap v4 liquidity in a narrow price range. ETH falls out of that range overnight. The position now earns no fees. The usual fix is to re-centre: close the range and open a new one around today's price. That costs a swap to rebalance the two tokens, plus gas, and the fees it brings back may not cover them.

When you wake up, the agent has done the sums. It replayed yesterday's real swaps against your range and against a re-centred one, quoted the swap at your size, and estimated the gas. The screen says the move earns $260.90 more than holding over the next day, after the swap and gas. That number is a projection, and it is large because the old range earns nothing at all. You sign one transaction with a cost cap. The agent checks gas again, checks that the ENS names of its two agents still point to the right keys (see below), and sends. A minute later it checks the new position and says hold.

Most mornings it says hold.

## Why admin, and not trading

My bet: agents are bad at finding new trades and good at admin. A trade needs an edge that other people do not have. A chore only needs someone to notice it: a range that drifted, a position that sat idle all weekend, a hedge that grew too big. Each chore has a gain and a cost, so an agent can answer it with arithmetic and show its working.

## Where this goes in 12 months

One admin agent for a whole onchain portfolio. **Built** means it runs today. **Next** means the parts exist. **Idea** means it does not exist yet.

| Chore | Status |
|---|---|
| Re-centre one Uniswap v4 position when the fees beat the swap and gas | built |
| Run the swap inside the same transaction as the move | next |
| Check every v4 position in a wallet, ranked by net gain | next |
| Check positions on other venues: Hyperliquid, prediction markets | idea |
| Tokenized stock pools that drift while stock markets are closed for the weekend | idea |
| Agents that find and check each other by ENS name and role | built for two agents |
| Buy better data, such as a sharper quote over x402, and show its price beside the gas it might save | idea |

Two agents act in a move today. One proposes and sends. The other approves for the owner. Each has an ENS name with a role record, and each refuses to act if the other's name points to the wrong key. With more agents, the same check lets them find each other by role.

The morning screen in a year: moved one, held six, and what each choice cost to make.

## Why now

Deciding is now cheaper than acting. On the recorded run, the model note for each decision cost $0.005 to $0.009 at list price. The gas for the move it judged was $0.68 to $1.13. So an agent can check a position every hour, and a day of checking costs less than one transaction.

Uniswap v4 lets one PositionManager call close a range and open a new one, so a move is a single transaction the owner can sign and cap.

## Proof that it already works

Sepolia is Ethereum's public test network. These were test positions with test tokens.

| Claim | Where to check |
|---|---|
| Two positions moved on Sepolia on 6 Dec 2026: a $20,000 and a $5,000 test position | [Move A](https://sepolia.etherscan.io/tx/0x0479d7d0c66a78652b08a71e5043c2df9987f7e4bd9c80cf22a9369e204e939e), [Move B](https://sepolia.etherscan.io/tx/0xd00a0fbdce33de88a1fb0dec8d3e676d582666c5729a2008b38dc404fd167d7c) |
| The gas estimate held. Move A was priced at $10.21 for the swap and gas; with the gas really used, $10.10. Move B: $2.30 and $2.21. The swap part is the mainnet quote, because on Sepolia the swap is not run | `web/demo.json` |
| After each move, the next check on the new position said hold | `web/demo.json` |
| Before Move A was sent, the agent resolved both ENS names and checked each key and role | `src/identity.ts`, `web/demo.json` |
| The verdict comes from one plain calculation. The model writes the log entry after the decision and cannot change it | `src/decide.ts`, `test/llm.test.ts` |
| 21 tests pass, 6 of them for refusing a move when a name is wrong | `npm test` |

Limits. The $260.90 is a projection from replaying the last day of swaps. On Sepolia the swap is priced on mainnet and not run; the agent's test tokens stand in for it. The ENS checks run inside the agent, not in a contract. In this demo one wallet owns both names; in use, the owner would hold the approver's name.
