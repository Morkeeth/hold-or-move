# Video · script and shot list

Length: about 2 minutes. Voice: Oscar. Picture: the four screens at 1440 wide, plus one terminal shot and one explorer shot. No music bed under the voice.

Numbers in {braces} come from the recorded Sepolia receipts in `receipts/`. Fill them from the receipt named in the shot before recording. Nothing in braces may reach the final cut.

## Script

**1 · The problem (0:00 to 0:20)**
Shot: screen 1, position A, out of range. The black range sits right of the price line.
> I have twenty thousand dollars in a Uniswap v4 position. ETH fell out of my range, so it earns nothing. The tools I looked at re-centre it when it leaves the range. They don't ask whether moving pays.

**2 · Hold (0:20 to 0:45)**
Shot: click "Should I move it?". Screen 2 shows Hold, {hold kept} kept, gas {gwei} gwei. Receipt: the HOLD on position A.
> So I asked. The agent replayed the last day of real ETH/USDC swaps on mainnet against both ranges, quoted the swap at my real size, and priced the gas. Gas is {gwei} gwei. Moving earns {gain} and costs {cost}. It says hold.

**3 · Move (0:45 to 1:15)**
Shot: the Checks list on screen 1, then screen 2 again with Move, {net} in blue dither. Receipt: the MOVE on position A.
> Same position, later. Gas dropped to {gwei} gwei. Same function, same floor. Now the move clears it by {net}. That is the only number I need.

**4 · Approve and mine (1:15 to 1:40)**
Shot: screen 3, press Approve. Screen 4, then the Sepolia explorer tab with the transaction.
> I sign this exact transaction, with a cost limit and a deadline. The agent checks gas again, then makes one call to the v4 PositionManager. It closes the old range and opens the new one. Quoted {cost quoted}, mined {cost mined}.

**5 · Then it holds (1:40 to 2:00)**
Shot: Check again on the new position. Screen 2 shows Hold.
> And the next check says hold. Most of the time, that is the right answer. This agent knows when to hold.

## Shot list

| # | Shot | Source | Ready |
|---|---|---|---|
| 1 | Screen 1, position A, out of range, 1440 wide | local app on the Sepolia run | after Sepolia run |
| 2 | Screen 2, HOLD on A, gas visible in the source line | HOLD receipt on A | after Sepolia run |
| 3 | Screen 1 Checks list, HOLD then MOVE rows | both receipts on A | after Sepolia run |
| 4 | Screen 2, MOVE on A | MOVE receipt on A | after Sepolia run |
| 5 | Screen 3, Approve pressed | same | after Sepolia run |
| 6 | Screen 4, mined, quoted against mined | same | after Sepolia run |
| 7 | Sepolia Etherscan, the move transaction | tx hash in the MOVE receipt | after Sepolia run |
| 8 | Screen 2, HOLD on the new position | recheck receipt | after Sepolia run |

## Before recording

- The Sepolia run must have a HOLD and a MOVE on the same position. Gas decides when the MOVE comes. If no MOVE comes within two hours of funding, widen or resize the position in `scripts/setup.ts`, say so in the README, and record the new run.
- Record from the recorded run (`web/demo.json`) if the live chain is slow. The screens are the same.
