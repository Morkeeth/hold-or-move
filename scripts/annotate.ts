// Add the admin note and its measured cost to receipts saved before the note existed.
// Only the new fields are written; mined and signed fields stay as they were.
// Usage: node node_modules/tsx/dist/cli.mjs scripts/annotate.ts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { withBrief } from "../src/llm.ts";

for (const f of readdirSync("receipts").filter((f) => f.endsWith(".json"))) {
  const r = JSON.parse(readFileSync(`receipts/${f}`, "utf8"));
  if (r.ai?.measured) continue;
  const { ai, data } = await withBrief(r);
  ai.addedAfterTheRun = true; // this receipt predates the note; the call was made later, on the saved facts
  const n = JSON.parse(readFileSync(`receipts/${f}`, "utf8")); // re-read, then add the two fields only
  n.ai = ai; n.data = data;
  writeFileSync(`receipts/${f}`, JSON.stringify(n, null, 2));
  console.log(f, n.decision.verdict, n.ai.measured ? `${n.ai.tokensIn} in, ${n.ai.tokensOut} out, $${n.ai.usd}` : n.ai.why);
}
