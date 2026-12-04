// The decision. Pure and deterministic: the same inputs always give the same verdict.
// MOVE only when the fees the move adds, minus everything the move costs, clear the owner's floor.

export type Policy = {
  /** Smallest net gain, in USD over the horizon, that justifies a move. */
  minNetUsd: number;
  horizonHours: number;
};

export type DecisionInput = {
  holdFeesUsd: number; // fees the current range earns on the replayed path
  moveFeesUsd: number; // fees the candidate range earns on the same path
  swapCostUsd: number; // value lost in the swap that restores the token ratio (quote vs mid)
  gasUsd: number; // move transaction plus swap, at mainnet gas price
  policy: Policy;
};

export type Verdict = "MOVE" | "HOLD";

export type Decision = {
  verdict: Verdict;
  gainUsd: number; // moveFees - holdFees
  costUsd: number; // swap + gas
  netUsd: number; // gain - cost: the one number
  paybackHours: number | null; // hours of extra fees needed to repay the cost
  reason: string;
};

const usd = (x: number) => (x < 0 ? "-$" : "$") + Math.abs(x).toFixed(2);

export function decide(i: DecisionInput): Decision {
  for (const [k, v] of Object.entries(i)) {
    if (typeof v === "number" && !Number.isFinite(v)) throw new Error(`decide: ${k} is not finite`);
  }
  if (i.swapCostUsd < 0 || i.gasUsd < 0) throw new Error("decide: costs cannot be negative");
  const gainUsd = i.moveFeesUsd - i.holdFeesUsd;
  const costUsd = i.swapCostUsd + i.gasUsd;
  const netUsd = gainUsd - costUsd;
  const perHour = gainUsd / i.policy.horizonHours;
  const paybackHours = perHour > 0 ? costUsd / perHour : null;
  const verdict: Verdict = netUsd >= i.policy.minNetUsd ? "MOVE" : "HOLD";

  const big = i.swapCostUsd >= i.gasUsd ? `the swap (${usd(i.swapCostUsd)})` : `gas (${usd(i.gasUsd)})`;
  let reason: string;
  if (verdict === "MOVE") {
    reason = `Moving earns ${usd(gainUsd)} more over ${i.policy.horizonHours}h and costs ${usd(costUsd)}. Net ${usd(netUsd)} clears your floor of ${usd(i.policy.minNetUsd)}.`;
  } else if (Math.abs(gainUsd) < 0.01) {
    reason = `You are already where the move would put you. Moving only adds ${usd(costUsd)} of cost.`;
  } else if (gainUsd < 0) {
    reason = `Your current range earns ${usd(i.holdFeesUsd)}, more than the new one would (${usd(i.moveFeesUsd)}). Moving only adds cost.`;
  } else if (netUsd < 0) {
    reason = `Moving earns ${usd(gainUsd)} more but costs ${usd(costUsd)}, mostly ${big}. Holding keeps ${usd(-netUsd)}.`;
  } else {
    reason = `Moving nets ${usd(netUsd)}, below your floor of ${usd(i.policy.minNetUsd)}.`;
  }
  return { verdict, gainUsd, costUsd, netUsd, paybackHours, reason };
}
