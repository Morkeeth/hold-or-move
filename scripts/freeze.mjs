// Freeze a recorded run into web/demo.json so the screens work as a static page with no wallet behind them.
// Usage: node scripts/freeze.mjs [sepolia|fork]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const which = process.argv[2] ?? "sepolia";
const deployment = JSON.parse(readFileSync(`deployments/${which}.json`, "utf8"));
const receipts = readdirSync("receipts").filter((f) => f.endsWith(".json")).sort().reverse()
  .map((f) => JSON.parse(readFileSync(`receipts/${f}`, "utf8")))
  .filter((r) => r.chain.fork === (which === "fork"));
writeFileSync("web/demo.json", JSON.stringify({ live: false, frozenAt: new Date().toISOString(), deployment, receipts }, null, 1));
console.log(`web/demo.json: ${receipts.length} receipts from ${which}`);
