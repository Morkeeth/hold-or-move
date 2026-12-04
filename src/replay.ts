// Fee replay from real mainnet Swap logs of the ETH/USDC v4 pool.
// Method: take the last N days of swaps, keep each swap's tick as an offset from the window's first tick,
// and replay that path from today's tick. A range earns a swap's fee in proportion to its share of active
// liquidity while the price is inside it. This answers: "if the next N days move like the last N days".
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MAINNET, MAINNET_RPC } from "./config.ts";
import { liquidityForUsd, usdOf } from "./math.ts";

/** p: the tick the trade really happened at, used to value its fee (set only on a mirrored path). */
export type Swap = { b: number; a0: number; a1: number; L: number; t: number; f: number; p?: number };
/** protocolFee: v4 packed protocol fee of the pool (lower 12 bits zeroForOne, upper 12 bits oneForZero), in pips. */
export type SwapWindow = { fromBlock: number; toBlock: number; fetchedAt: string; poolId: string; protocolFee?: number; swaps: Swap[] };

const SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
const BLOCKS_PER_DAY = 7200;

async function rpc(method: string, params: unknown[], url = MAINNET_RPC): Promise<any> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(45_000),
      });
      const j: any = await r.json();
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j.result;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
  }
}

function word(data: string, i: number): bigint {
  return BigInt("0x" + data.slice(2 + 64 * i, 2 + 64 * (i + 1)));
}
function signed(x: bigint): bigint {
  return x >= 1n << 255n ? x - (1n << 256n) : x;
}

export function decodeSwap(log: { blockNumber: string; data: string }): Swap {
  const d = log.data;
  return {
    b: Number(BigInt(log.blockNumber)),
    a0: Number(signed(word(d, 0))),
    a1: Number(signed(word(d, 1))),
    L: Number(word(d, 3)),
    t: Number(signed(word(d, 4))),
    f: Number(word(d, 5)),
  };
}

export async function fetchWindow(days: number, cacheDir = "data"): Promise<SwapWindow> {
  const head = Number(BigInt(await rpc("eth_blockNumber", [])));
  const toBlock = head - (head % 600); // round so reruns in the same two hours hit the cache
  const fromBlock = toBlock - days * BLOCKS_PER_DAY;
  const file = `${cacheDir}/swaps-${fromBlock}-${toBlock}.json`;
  if (existsSync(file)) {
    const cached: SwapWindow = JSON.parse(readFileSync(file, "utf8"));
    if (cached.protocolFee === undefined) { cached.protocolFee = await protocolFeeAt(toBlock); writeFileSync(file, JSON.stringify(cached)); }
    return cached;
  }
  const swaps: Swap[] = [];
  for (let start = fromBlock; start < toBlock; start += BLOCKS_PER_DAY) {
    const end = Math.min(start + BLOCKS_PER_DAY - 1, toBlock);
    const logs = await rpc("eth_getLogs", [
      {
        fromBlock: "0x" + start.toString(16),
        toBlock: "0x" + end.toString(16),
        address: MAINNET.poolManager,
        topics: [SWAP_TOPIC, MAINNET.poolId],
      },
    ]);
    for (const l of logs) swaps.push(decodeSwap(l));
  }
  const w: SwapWindow = { fromBlock, toBlock, fetchedAt: new Date().toISOString(), poolId: MAINNET.poolId, protocolFee: await protocolFeeAt(toBlock), swaps };
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(file, JSON.stringify(w));
  return w;
}

/** StateView.getSlot0(poolId).protocolFee, read at the latest block (public RPCs refuse old state).
 *  The fee is a governance setting, so the latest value is assumed to hold across the 24h window. */
async function protocolFeeAt(_block: number): Promise<number> {
  const out: string = await rpc("eth_call", [{ to: MAINNET.stateView, data: "0xc815641c" + MAINNET.poolId.slice(2) }, "latest"]);
  return Number(BigInt("0x" + out.slice(2 + 64 * 2, 2 + 64 * 3)));
}

/** The LP's share of a swap's fee rate. v4 charges protocolFee first, then lpFee on the rest:
 *  swapFee = pf + lp - pf*lp/1e6, so lp = (swapFee - pf) / (1 - pf/1e6). Returns a fraction of input. */
export function lpFeeRate(swapFeePips: number, packedProtocolFee: number, zeroForOne: boolean): number {
  const pf = zeroForOne ? packedProtocolFee & 0xfff : (packedProtocolFee >> 12) & 0xfff;
  return ((swapFeePips - pf) / (1 - pf / 1e6)) / 1e6;
}

export type ReplayResult = {
  feesUsd: number;
  inRangeShare: number; // share of blocks the replayed price spent inside the range
  swapsInRange: number;
};

/**
 * Fees a range of `usd` value would have earned on the replayed path.
 * tl, tu: range ticks. nowTick: today's tick. The path is shifted so its first tick equals nowTick.
 */
export function replayRange(w: SwapWindow, usd: number, tl: number, tu: number, nowTick: number): ReplayResult {
  const s = w.swaps;
  if (s.length === 0) return { feesUsd: 0, inRangeShare: 0, swapsInRange: 0 };
  // Known limit: each swap's fee is shared using the active liquidity reported after the swap,
  // even when the swap crossed initialised ticks with different liquidity on the way.
  const shift = nowTick - s[0].t;
  // Liquidity is sized once, at today's price, from the position's USD value.
  const Lpos = liquidityForUsd(usd, tl, tu, nowTick);
  let fees = 0, inBlocks = 0, inSwaps = 0;
  let prev = s[0].t + shift;
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    const cur = x.t + shift;
    const lo = Math.min(prev, cur), hi = Math.max(prev, cur);
    let frac: number;
    if (hi === lo) frac = cur >= tl && cur < tu ? 1 : 0;
    else frac = Math.max(0, Math.min(hi, tu) - Math.max(lo, tl)) / (hi - lo);
    if (frac > 0) {
      // v4 Swap amounts are the swapper's deltas: the negative side is what the swapper paid in.
      const in0 = x.a0 < 0 ? -x.a0 : 0;
      const in1 = x.a1 < 0 ? -x.a1 : 0;
      const feeUsd = usdOf(in0, in1, x.p ?? x.t) * lpFeeRate(x.f, w.protocolFee ?? 0, in0 > 0);
      const share = Lpos / (x.L + Lpos);
      fees += feeUsd * share * frac;
      inSwaps++;
    }
    const next = s[i + 1];
    if (next && cur >= tl && cur < tu) inBlocks += next.b - x.b;
    prev = cur;
  }
  const span = Math.max(1, s[s.length - 1].b - s[0].b);
  return { feesUsd: fees, inRangeShare: inBlocks / span, swapsInRange: inSwaps };
}

export const windowDays = (w: SwapWindow) => (w.toBlock - w.fromBlock) / BLOCKS_PER_DAY;
export { rpc as mainnetRpc };

/** The window replayed in both directions: each tick offset mirrored around the start. */
export function mirrored(w: SwapWindow): SwapWindow {
  const s0 = w.swaps[0]?.t ?? 0;
  return { ...w, swaps: w.swaps.map((x) => ({ ...x, t: 2 * s0 - x.t, p: x.t })) };
}

/**
 * Drift-neutral projection: the average of the real path and its mirror. It keeps the window's volatility
 * and volume but does not bet that the last 24 hours' trend continues.
 */
export function replayNeutral(w: SwapWindow, usd: number, tl: number, tu: number, nowTick: number): ReplayResult & { up: number; down: number } {
  const a = replayRange(w, usd, tl, tu, nowTick);
  const b = replayRange(mirrored(w), usd, tl, tu, nowTick);
  return {
    feesUsd: (a.feesUsd + b.feesUsd) / 2,
    inRangeShare: (a.inRangeShare + b.inRangeShare) / 2,
    swapsInRange: Math.round((a.swapsInRange + b.swapsInRange) / 2),
    up: a.feesUsd, down: b.feesUsd,
  };
}

