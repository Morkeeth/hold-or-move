import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../src/decide.ts";
import { amountsFor, liquidityForUsd, usdOf, tickForUsd, usdPerEth, priceAt } from "../src/math.ts";
import { replayRange, decodeSwap, type SwapWindow } from "../src/replay.ts";

const policy = { minNetUsd: 5, horizonHours: 24 };

test("MOVE when the gain clears cost plus the floor", () => {
  const d = decide({ holdFeesUsd: 0, moveFeesUsd: 60, swapCostUsd: 8, gasUsd: 1, policy });
  assert.equal(d.verdict, "MOVE");
  assert.equal(d.netUsd, 51);
});

test("HOLD when cost exceeds the gain, and the reason names the swap", () => {
  const d = decide({ holdFeesUsd: 10, moveFeesUsd: 14, swapCostUsd: 6, gasUsd: 0.5, policy });
  assert.equal(d.verdict, "HOLD");
  assert.ok(d.netUsd < 0);
  assert.match(d.reason, /the swap/);
});

test("HOLD when net is positive but below the owner's floor", () => {
  const d = decide({ holdFeesUsd: 0, moveFeesUsd: 7, swapCostUsd: 2, gasUsd: 1, policy });
  assert.equal(d.verdict, "HOLD");
  assert.match(d.reason, /below your floor/);
});

test("the floor is inclusive", () => {
  const d = decide({ holdFeesUsd: 0, moveFeesUsd: 10, swapCostUsd: 4, gasUsd: 1, policy });
  assert.equal(d.verdict, "MOVE");
});

test("one input change flips the verdict: same function, bigger swap", () => {
  const base = { holdFeesUsd: 5, moveFeesUsd: 40, gasUsd: 1, policy };
  assert.equal(decide({ ...base, swapCostUsd: 10 }).verdict, "MOVE");
  assert.equal(decide({ ...base, swapCostUsd: 40 }).verdict, "HOLD");
});

test("rejects bad numbers instead of guessing", () => {
  assert.throws(() => decide({ holdFeesUsd: NaN, moveFeesUsd: 1, swapCostUsd: 0, gasUsd: 0, policy }));
  assert.throws(() => decide({ holdFeesUsd: 0, moveFeesUsd: 1, swapCostUsd: -1, gasUsd: 0, policy }));
});

test("liquidity maths round-trips a USD value", () => {
  const t = Math.round(tickForUsd(1500));
  assert.ok(Math.abs(usdPerEth(priceAt(t)) - 1500) < 1);
  const L = liquidityForUsd(10_000, t - 500, t + 500, t);
  const [a0, a1] = amountsFor(L, t - 500, t + 500, t);
  assert.ok(Math.abs(usdOf(a0, a1, t) - 10_000) < 0.01);
  // below the range the position is all token0, above it all token1
  assert.equal(amountsFor(L, t + 10, t + 500, t)[1], 0);
  assert.equal(amountsFor(L, t - 500, t - 10, t)[0], 0);
});

test("replay pays only while the price is in range", () => {
  const t0 = -203000;
  const sw = (b: number, t: number) => ({ b, a0: -1e18, a1: 1500e6, L: 1e17, t, f: 500 });
  const w: SwapWindow = { fromBlock: 0, toBlock: 100, fetchedAt: "", poolId: "", swaps: [sw(0, t0), sw(50, t0), sw(100, t0)] };
  const inside = replayRange(w, 10_000, t0 - 100, t0 + 100, t0);
  const outside = replayRange(w, 10_000, t0 + 200, t0 + 400, t0);
  assert.ok(inside.feesUsd > 0);
  assert.equal(outside.feesUsd, 0);
  assert.equal(inside.inRangeShare, 1);
});

test("decodes signed v4 Swap data", () => {
  const w = (x: bigint) => (x < 0n ? (1n << 256n) + x : x).toString(16).padStart(64, "0");
  const data = "0x" + [w(-5n), w(7n), w(1n), w(9n), w(-203000n), w(500n)].join("");
  const s = decodeSwap({ blockNumber: "0x10", data });
  assert.deepEqual(s, { b: 16, a0: -5, a1: 7, L: 9, t: -203000, f: 500 });
});

test("LP fee excludes the protocol's cut (mainnet pool: 625 pips charged, 125 to protocol)", async () => {
  const { lpFeeRate } = await import("../src/replay.ts");
  const packed = (125 << 12) | 125;
  assert.ok(Math.abs(lpFeeRate(625, packed, true) - 0.0005) < 1e-6);
  assert.ok(Math.abs(lpFeeRate(500, 0, false) - 0.0005) < 1e-12);
});

test("an already centred position holds with a plain reason", () => {
  const d = decide({ holdFeesUsd: 74.37, moveFeesUsd: 74.37, swapCostUsd: 0, gasUsd: 6.57, policy });
  assert.equal(d.verdict, "HOLD");
  assert.match(d.reason, /already where the move would put you/);
});

test("drift-neutral replay does not reward a range for the window's trend", async () => {
  const { replayNeutral } = await import("../src/replay.ts");
  const t0 = -203000;
  const sw = (b: number, t: number) => ({ b, a0: -1e18, a1: 1500e6, L: 1e17, t, f: 500 });
  // price walks down 400 ticks: a range below the start earns on the real path, a range above on the mirror
  const w: SwapWindow = { fromBlock: 0, toBlock: 400, fetchedAt: "", poolId: "", swaps: [0, 1, 2, 3, 4].map((i) => sw(i * 100, t0 - i * 100)) };
  const below = replayNeutral(w, 10_000, t0 - 400, t0 - 200, t0);
  const above = replayNeutral(w, 10_000, t0 + 200, t0 + 400, t0);
  assert.ok(Math.abs(below.feesUsd / above.feesUsd - 1) < 0.02, `${below.feesUsd} vs ${above.feesUsd}`);
  assert.ok(below.up > 0 && below.down === 0);
});
