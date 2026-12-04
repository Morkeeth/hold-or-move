import { fetchWindow, replayRange, windowDays } from "../src/replay.ts";
import { usdPerEth, priceAt } from "../src/math.ts";
const w = await fetchWindow(Number(process.argv[2] ?? 7));
const s = w.swaps;
console.log("swaps", s.length, "days", windowDays(w), "blocks", w.fromBlock, w.toBlock);
let agree = 0, n = 0;
for (let i = 1; i < s.length; i++) { const d = s[i].t - s[i-1].t; if (d === 0 || s[i].a0 === 0) continue; n++; if ((s[i].a0 < 0) === (d < 0)) agree++; }
console.log("sign check: a0<0 matches tick down in", agree, "of", n);
const now = s[s.length-1].t;
console.log("first tick", s[0].t, usdPerEth(priceAt(s[0].t)).toFixed(0), "last", now, usdPerEth(priceAt(now)).toFixed(0));
let vol = 0; for (const x of s) vol += (x.a1 < 0 ? -x.a1 : x.a1) / 1e6; console.log("usdc-side volume $", vol.toFixed(0));
for (const w2 of [100, 500, 1000, 3000]) { const r = replayRange(w, 10000, now - w2, now + w2, now); console.log("±"+w2, "fees $", r.feesUsd.toFixed(2), "in range", (r.inRangeShare*100).toFixed(0)+"%"); }
