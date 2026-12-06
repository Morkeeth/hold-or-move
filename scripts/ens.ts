// Give the two agents ENS names on Sepolia (ENSv2), once. The agent wallet registers both names.
//   <label>-lp.eth            -> the LP agent's sending address, with a role record
//   <label>-orchestrator.eth  -> the key that signs the LP agent's plans, with a role record
// Sepolia runs ENSv2; addresses from docs.ens.domains/learn/deployments (read 6 Dec 2026).
// Rent is paid in the deployment's MockUSDC test token, minted by the wallet itself.
// Usage: EXEC_RPC=<sepolia rpc> node node_modules/tsx/dist/cli.mjs scripts/ens.ts [label]
import { readFileSync, writeFileSync } from "node:fs";
import { encodeFunctionData, keccak256, namehash, parseAbi, stringToHex, toHex, zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { pub, walletFor, loadKey } from "../src/chain.ts";
import { ENS, resolveAgent } from "../src/ens.ts";
import { EXEC_RPC } from "../src/config.ts";

const isFork = EXEC_RPC.includes("127.0.0.1") || EXEC_RPC.includes("localhost");
const label = process.argv[2];
if (!label) throw new Error("usage: scripts/ens.ts <label>  (registers <label>-lp.eth and <label>-orchestrator.eth)");
const ROLE_ALL = 97433442466041370085516424616860560815230619921n; // the role bitmap a real PermissionedResolver deploy on Sepolia grants its owner (tx 0x281de11a)
const wallet = walletFor("agent");
const agent = wallet.account.address;
const orchestrator = privateKeyToAccount(loadKey("owner")).address;
const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

const registrar = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256, uint256)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
]);
const token = parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 value) returns (bool)"]);
const resolver = parseAbi([
  "function setAddr(bytes32 node, address a)",
  "function setText(bytes32 node, string key, string value)",
  "function multicall(bytes[] data) returns (bytes[])",
]);
const factory = parseAbi(["function deployProxy(address implementation, uint256 salt, bytes data) returns (address)"]);
const permissioned = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function setText(bytes name, string key, string value)",
]);
/** DNS wire format, as ENSv2 resolvers take names. */
const dns = (name: string): Hex => {
  const parts = name.split(".").map((l) => { const b = new TextEncoder().encode(l); return [b.length, ...b]; });
  return toHex(new Uint8Array([...parts.flat(), 0]));
};
const send = async (to: Address, data: Hex) => {
  const hash = await wallet.sendTransaction({ to, data });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
  if (r.status !== "success") throw new Error(`reverted: ${hash}`);
  return hash;
};

const agents = {
  lp: { name: `${label}-lp`, address: agent, role: "LP agent. Prices HOLD against one bounded move for a Uniswap v4 position. Sends only moves the orchestrator signed." },
  orchestrator: { name: `${label}-orchestrator`, address: orchestrator, role: "Orchestrator. Signs or refuses the LP agent's plans for the owner, within the owner's policy." },
};
const duration = 31_536_000n;
const txs: Record<string, string> = {};
for (const a of Object.values(agents) as any[]) {
  const full = `${a.name}.eth`;
  const init = encodeFunctionData({ abi: permissioned, functionName: "initialize", args: [[{ account: agent, roleBitmap: ROLE_ALL }], [
    encodeFunctionData({ abi: permissioned, functionName: "setAddress", args: [dns(full), 60n, a.address] }),
    encodeFunctionData({ abi: permissioned, functionName: "setText", args: [dns(full), "role", a.role] }),
    encodeFunctionData({ abi: permissioned, functionName: "setText", args: [dns(full), "description", "Hold or Move: an agent pair for Uniswap v4 positions."] }),
  ]] });
  const salt = BigInt(keccak256(stringToHex(full)));
  const { result } = await pub.simulateContract({ account: wallet.account, address: ENS.factory, abi: factory, functionName: "deployProxy", args: [ENS.resolverImpl, salt, init] });
  if ((await pub.getCode({ address: result }))?.length) log(`${full} resolver exists at ${result}`);
  else { txs[`${a.name}.resolver`] = await send(ENS.factory, encodeFunctionData({ abi: factory, functionName: "deployProxy", args: [ENS.resolverImpl, salt, init] })); log(`${full} resolver ${result}`); }
  a.resolver = result;
}
const todo = [];
for (const a of Object.values(agents)) {
  if (await pub.readContract({ address: ENS.registrar, abi: registrar, functionName: "isAvailable", args: [a.name] })) todo.push(a);
  else log(`${a.name}.eth already registered`);
}
if (todo.length) {
  let total = 0n;
  for (const a of todo) {
    const [base, premium] = await pub.readContract({ address: ENS.registrar, abi: registrar, functionName: "getRegisterPrice", args: [a.name, duration, ENS.paymentToken] });
    total += base + premium;
  }
  txs.mint = await send(ENS.paymentToken, encodeFunctionData({ abi: token, functionName: "mint", args: [agent, total * 2n] }));
  txs.approve = await send(ENS.paymentToken, encodeFunctionData({ abi: token, functionName: "approve", args: [ENS.registrar, total * 2n] }));
  const secrets = todo.map((a) => keccak256(stringToHex(`${a.name}-${Date.now()}`)));
  for (const [i, a] of todo.entries()) {
    const c = await pub.readContract({ address: ENS.registrar, abi: registrar, functionName: "makeCommitment", args: [a.name, agent, secrets[i], zeroAddress, a.resolver, duration, zeroHash] });
    txs[`${a.name}.commit`] = await send(ENS.registrar, encodeFunctionData({ abi: registrar, functionName: "commit", args: [c] }));
  }
  const wait = Number(await pub.readContract({ address: ENS.registrar, abi: registrar, functionName: "MIN_COMMITMENT_AGE" })) + 10;
  log(`committed ${todo.length}; waiting ${wait} s`);
  if (isFork) { await pub.request({ method: "evm_increaseTime" as any, params: [toHex(wait)] as any }); await pub.request({ method: "evm_mine" as any, params: [] as any }); }
  else await new Promise((ok) => setTimeout(ok, wait * 1000));
  for (const [i, a] of todo.entries()) {
    if (a.resolver === undefined) throw new Error("resolver not deployed");
    txs[`${a.name}.register`] = await send(ENS.registrar, encodeFunctionData({ abi: registrar, functionName: "register", args: [a.name, agent, secrets[i], zeroAddress, a.resolver, duration, ENS.paymentToken, zeroHash] }));
    log(`registered ${a.name}.eth`);
  }
}
const out = { agent: await resolveAgent(`${agents.lp.name}.eth`), orchestrator: await resolveAgent(`${agents.orchestrator.name}.eth`), txs, fork: isFork, at: new Date().toISOString() };
if (!isFork) writeFileSync("deployments/ens-sepolia.json", JSON.stringify(out, null, 2));
if (out.agent.address.toLowerCase() !== agent.toLowerCase() || out.orchestrator.address.toLowerCase() !== orchestrator.toLowerCase())
  throw new Error("a name resolves to someone else's key; policy.json left unchanged");
const policy = JSON.parse(readFileSync("policy.json", "utf8"));
policy.agentName = `${agents.lp.name}.eth`; policy.orchestratorName = `${agents.orchestrator.name}.eth`;
writeFileSync("policy.json", JSON.stringify(policy, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
