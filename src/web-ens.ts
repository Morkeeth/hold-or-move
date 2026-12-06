// The live ENS check on the demo page. It runs in the browser, against Sepolia, every time the page loads.
// Nothing here is a saved result: the names, the addresses, the resolvers, the role records and the sender of
// Move A are all read now. The verdict comes from src/identity.ts, the same check the agent runs before it signs
// and again before it sends.
import { createPublicClient, fallback, http, type Hex } from "viem";
import { normalize } from "viem/ens";
import { sepolia } from "viem/chains";
import { refusal, type Identity } from "./identity.ts";

const UNIVERSAL_RESOLVER = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe"; // ENSv2 on Sepolia, same as src/ens.ts
const EXPLORER = "https://sepolia.etherscan.io";
const pub = createPublicClient({
  chain: sepolia,
  transport: fallback([http("https://ethereum-sepolia-rpc.publicnode.com"), http("https://sepolia.drpc.org"), http("https://rpc.sepolia.org")]),
  ccipRead: false, // a resolver cannot make the page fetch an arbitrary URL
});

type Resolved = Identity & { resolver: string };

async function resolve(name: string): Promise<Resolved> {
  const n = normalize(name.trim());
  const opts = { name: n, universalResolverAddress: UNIVERSAL_RESOLVER } as const;
  const [address, role, resolver] = await Promise.all([
    pub.getEnsAddress(opts), // an RPC failure throws and is shown as such, never as a refusal
    pub.getEnsText({ ...opts, key: "role" }),
    pub.getEnsResolver(opts).catch(() => null),
  ]);
  return { name: n, address: address ?? "", role: role ?? "", resolver: resolver ?? "" };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const addr = (a: string) => (a ? `<a class="link num" href="${EXPLORER}/address/${a}" target="_blank" rel="noopener">${a.slice(0, 6)}…${a.slice(-4)}</a>` : `<span class="k">none</span>`);
const app = (n: string) => `<a class="link" href="https://sepolia.app.ens.domains/${esc(n)}" target="_blank" rel="noopener">${esc(n)}</a>`;

function row(label: string, r: Resolved) {
  return `<dt>${label}</dt><dd>${app(r.name)}</dd>
    <dt class="k">resolves to</dt><dd>${addr(r.address)}</dd>
    <dt class="k">resolver</dt><dd>${addr(r.resolver)}</dd>
    <dt class="k">role record</dt><dd class="role">${esc(r.role || "none")}</dd>`;
}

let expected: { agentAddress: string; ownerAddress: string; tx: string } | null = null;
let names = { agent: "", orchestrator: "" };
let seq = 0; // only the latest check may draw its result

async function check(agentName: string, orchestratorName: string) {
  const el = document.querySelector("#ens-result")!;
  const mine = ++seq;
  el.innerHTML = `<p class="status">Resolving on Sepolia…</p>`;
  try {
    const [agent, orchestrator] = await Promise.all([resolve(agentName), resolve(orchestratorName)]);
    if (mine !== seq) return;
    const no = refusal({ agent, orchestrator }, expected!);
    el.innerHTML = `<dl class="cost">${row("Agent", agent)}${row("Orchestrator", orchestrator)}</dl>
      <dl class="cost">
        <dt>Wallet that sent Move A</dt><dd>${addr(expected!.agentAddress)} <a class="link k" href="${EXPLORER}/tx/${expected!.tx}" target="_blank" rel="noopener">tx</a></dd>
        <dt>Owner in policy, saved run</dt><dd>${addr(expected!.ownerAddress)}</dd>
      </dl>
      <p class="verdict ${no ? "" : "move"}">${no ? "Refused" : "Match: the agent may sign and send"}</p>
      <p class="reason">${no ? esc(no) + ". The agent stops here: no signature, no transaction." : "Both names resolve to the keys in this move, and each role record carries its role."}</p>`;
  } catch (e) {
    if (mine !== seq) return;
    el.innerHTML = `<p class="reason">Sepolia did not answer: ${esc(String((e as Error).message ?? e)).slice(0, 160)}. Reload to try again.</p>`;
  }
}

async function main() {
  const box = document.querySelector("#ens");
  if (!box) return;
  const demo = await (await fetch("demo.json")).json();
  const a = demo.deployment.positions.find((p: { label: string }) => p.label === "A");
  const moveA = demo.receipts.find((r: any) => r.status === "MINED" && r.position.tokenId === a?.tokenId);
  if (!moveA?.policy?.agentName) { box.innerHTML = ""; return; } // a saved run without a move or without names has nothing to check
  names = { agent: moveA.policy.agentName, orchestrator: moveA.policy.orchestratorName };
  const tx = await pub.getTransaction({ hash: moveA.execution.tx as Hex }); // who actually sent Move A, read now
  expected = { agentAddress: tx.from, ownerAddress: moveA.policy.owner, tx: moveA.execution.tx };
  box.innerHTML = `<p class="meta">Live ENS check · Sepolia, read in your browser now</p>
    <h2>Before it signs and before it sends, the agent resolves both names.</h2>
    <p class="under">If either name points to another key, or its role record is wrong, the move is refused.</p>
    <div id="ens-result"></div>
    <div class="actions">
      <button class="go" id="ens-wrong">Try a wrong name</button>
      <button class="quiet" id="ens-right">Use the real names</button>
    </div>
    <form id="ens-try" class="try"><input id="ens-name" placeholder="any .eth name as the agent" autocomplete="off" spellcheck="false"><button class="quiet">Check</button></form>`;
  document.querySelector("#ens-wrong")!.addEventListener("click", () => check(names.orchestrator, names.agent)); // the two names swapped
  document.querySelector("#ens-right")!.addEventListener("click", () => check(names.agent, names.orchestrator));
  document.querySelector("#ens-try")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = (document.querySelector("#ens-name") as HTMLInputElement).value;
    if (n.trim()) check(n, names.orchestrator);
  });
  // #wrong opens the page on the swapped names, so the refusal can be linked directly.
  if (location.hash === "#wrong") await check(names.orchestrator, names.agent);
  else await check(names.agent, names.orchestrator);
}
main().catch((e) => {
  const box = document.querySelector("#ens");
  if (box) box.innerHTML = `<p class="meta">Live ENS check</p><p class="reason">Could not reach Sepolia: ${esc(String(e?.message ?? e)).slice(0, 160)}</p>`;
});
