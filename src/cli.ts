// Command line for the agent.
//   cli decide  <tokenId>    -> a saved check  (HOLD, or AWAITING_APPROVAL with a plan)
//   cli approve <checkId>  -> the owner signs the exact plan (EIP-712)
//   cli execute <checkId>  -> checks the signature and cost cap, sends the move, reconciles quoted vs mined
import { decideFor, approve, execute } from "./agent.ts";

const [cmd, arg] = process.argv.slice(2);
const out =
  cmd === "decide" ? await decideFor(BigInt(arg)) :
  cmd === "approve" ? await approve(arg) :
  cmd === "execute" ? await execute(arg) : null;
if (!out) { console.error("usage: decide <tokenId> | approve <checkId> | execute <checkId>"); process.exit(2); }
const d = out.decision;
console.log(`${out.status}  ${out.id}`);
console.log(`hold $${out.hold.feesUsd}  move $${out.move.feesUsd}  cost $${d.costUsd} (swap $${out.swap.costUsd}, gas $${out.gas.usd})  net $${d.netUsd}`);
console.log(d.reason);
if (out.execution) console.log(`mined ${out.execution.tx}  gas ${out.execution.gasUsed}  new position #${out.execution.newTokenId}`);
