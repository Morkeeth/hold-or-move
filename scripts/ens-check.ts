// Resolve both agent names on Sepolia and print them. Usage: EXEC_RPC=<sepolia rpc> tsx scripts/ens-check.ts <name> <name>
import { resolveAgent } from "../src/ens.ts";
for (const n of process.argv.slice(2)) console.log(JSON.stringify(await resolveAgent(n)));
