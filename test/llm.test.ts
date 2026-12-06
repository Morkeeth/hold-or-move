import { test } from "node:test";
import assert from "node:assert/strict";
import { withBrief, type Runner } from "../src/llm.ts";

// A finished receipt, as decideFor saves it before the note runs.
const receipt = {
  id: "x", status: "AWAITING_APPROVAL", policy: { minNetUsd: 5, horizonHours: 24 },
  position: { tokenId: "1", valueUsd: 1000, inRange: false, lowUsd: 3000, highUsd: 3200 },
  market: { execUsd: 3500, window: { swaps: 3000 } },
  hold: { feesUsd: 0 }, move: { feesUsd: 60 }, swap: { costUsd: 8 }, gas: { usd: 1, gwei: 2 },
  decision: { verdict: "MOVE", netUsd: 51, reason: "r" },
  plan: { calldataHash: "0xabc", maxCostCents: 1350 },
};
const ok: Runner = async () => ({ result: "Checked. Watch gas.", usage: { input_tokens: 10, cache_creation_input_tokens: 600, cache_read_input_tokens: 0, output_tokens: 40 }, total_cost_usd: 0.002 });
const broken: Runner = async () => { throw new Error("no claude"); };

for (const [name, run, env] of [["on", ok, undefined], ["failing", broken, undefined], ["off", ok, "off"]] as const) {
  test(`the note never changes the verdict or the signed plan (model ${name})`, async () => {
    if (env) process.env.LLM = env; else delete process.env.LLM;
    const before = JSON.stringify(receipt);
    const r = await withBrief(receipt, run);
    assert.equal(JSON.stringify(receipt), before, "input receipt untouched");
    const { ai, data, ...rest } = r;
    assert.deepEqual(rest, receipt, "every field but the note is identical");
    assert.equal(r.decision.verdict, "MOVE");
    assert.equal(r.plan.calldataHash, "0xabc");
    assert.equal(data.usd, 0);
    assert.equal(ai.measured, name === "on");
    if (name === "on") { assert.equal(ai.tokensIn, 610); assert.equal(ai.tokensOut, 40); assert.equal(ai.usd, 0.002); }
    delete process.env.LLM;
  });
}
