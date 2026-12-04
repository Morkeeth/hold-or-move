// Concentrated liquidity maths in floating point. Used for the decision, never for settlement.
// Price is token1 per token0 in raw units (USDC 6 dec per ETH 18 dec), the same unit as v4 ticks.
import { DEC0, DEC1 } from "./config.ts";

export const sqrtAt = (tick: number) => Math.pow(1.0001, tick / 2);
export const priceAt = (tick: number) => Math.pow(1.0001, tick);
export const tickAt = (price: number) => Math.log(price) / Math.log(1.0001);

/** USD per ETH from a raw price. */
export const usdPerEth = (rawPrice: number) => rawPrice * 10 ** (DEC0 - DEC1);
export const tickForUsd = (usd: number) => tickAt(usd / 10 ** (DEC0 - DEC1));

export const alignDown = (tick: number, spacing: number) => Math.floor(tick / spacing) * spacing;

/** Raw token amounts held by liquidity L in [tl, tu] at the current tick. */
export function amountsFor(L: number, tl: number, tu: number, tick: number): [number, number] {
  const sa = sqrtAt(tl), sb = sqrtAt(tu), sp = sqrtAt(tick);
  if (sp <= sa) return [(L * (sb - sa)) / (sa * sb), 0];
  if (sp >= sb) return [0, L * (sb - sa)];
  return [(L * (sb - sp)) / (sp * sb), L * (sp - sa)];
}

/** USD value of raw amounts at a tick (token1 is USDC). */
export function usdOf(a0: number, a1: number, tick: number): number {
  return (a0 * priceAt(tick) + a1) / 10 ** DEC1;
}

/** Liquidity that a USD value buys in [tl, tu] at the current tick. */
export function liquidityForUsd(usd: number, tl: number, tu: number, tick: number): number {
  const [a0, a1] = amountsFor(1, tl, tu, tick);
  return usd / usdOf(a0, a1, tick);
}

/** Largest liquidity that fits in the given raw amounts. */
export function liquidityForAmounts(a0: number, a1: number, tl: number, tu: number, tick: number): number {
  const [u0, u1] = amountsFor(1, tl, tu, tick);
  const l0 = u0 > 0 ? a0 / u0 : Infinity;
  const l1 = u1 > 0 ? a1 / u1 : Infinity;
  return Math.min(l0, l1);
}
