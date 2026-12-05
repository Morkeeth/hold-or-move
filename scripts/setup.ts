// One-time demo setup on Sepolia (or a Sepolia fork): two test tokens with mainnet decimals,
// one v4 pool at today's mainnet ETH/USDC price, and the LP's two starting positions.
// Usage: tsx scripts/setup.ts            (EXEC_RPC decides the chain; on anvil it funds the wallet itself)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { encodeAbiParameters, pad, toHex, parseEventLogs, type Address, type Hex } from "viem";
import {
  pub, walletFor, erc20, permit2Abi, poolManagerAbi, posmAbi, poolKeyOf, readSlot0,
  mintCalldata, deadline, create2Address, maxUint160, maxUint256,
} from "../src/chain.ts";
import { SEPOLIA, MAINNET, EXEC_RPC } from "../src/config.ts";
import { mainnetSlot0 } from "../src/market.ts";
import { fetchWindow } from "../src/replay.ts";
import { alignDown, amountsFor, liquidityForUsd, tickForUsd, usdPerEth, priceAt } from "../src/math.ts";

const DEPLOY = "deployments/sepolia.json";
const agent = walletFor("agent");
const me = agent.account.address;
const isFork = EXEC_RPC.includes("127.0.0.1") || EXEC_RPC.includes("localhost");
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function send(to: Address, data: Hex, value = 0n) {
  const hash = await agent.sendTransaction({ to, data, value });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== "success") throw new Error(`reverted: ${hash}`);
  return r;
}

if (isFork) {
  await pub.request({ method: "anvil_setBalance" as any, params: [me, toHex(10n ** 18n)] as any });
  log("fork: funded", me, "with 1 ETH");
}

const art = JSON.parse(readFileSync("out/TestToken.sol/TestToken.json", "utf8"));
const initCode = (name: string, sym: string, dec: number) =>
  (art.bytecode.object + encodeAbiParameters([{ type: "string" }, { type: "string" }, { type: "uint8" }], [name, sym, dec]).slice(2)) as Hex;

const usdcInit = initCode("Test USDC (LP demo)", "tUSDC", 6);
const wethInit = initCode("Test WETH (LP demo)", "tWETH", 18);
// SETUP_TAG gives a fresh pair of tokens and a fresh pool at today's price (default "1").
const TAG = BigInt(process.env.SETUP_TAG ?? "1") * 1_000_000n;
const usdcSalt = pad(toHex(TAG + 1n), { size: 32 });
const usdcAddr = create2Address(usdcSalt, usdcInit);
// tWETH must sort first so the pool's tick has the same meaning as mainnet ETH/USDC.
let n = TAG + 2n;
while (create2Address(pad(toHex(n), { size: 32 }), wethInit).toLowerCase() >= usdcAddr.toLowerCase()) n++;
const wethSalt = pad(toHex(n), { size: 32 });
const wethAddr = create2Address(wethSalt, wethInit);

for (const [addr, salt, code] of [[usdcAddr, usdcSalt, usdcInit], [wethAddr, wethSalt, wethInit]] as const) {
  if ((await pub.getCode({ address: addr }))?.length) { log("token exists", addr); continue; }
  await send(SEPOLIA.create2Deployer, (salt + code.slice(2)) as Hex);
  log("token deployed", addr);
}

const key = poolKeyOf(wethAddr, usdcAddr);
const main = await mainnetSlot0();
const slot = await readSlot0(key);
if (slot.sqrtPriceX96 === 0n) {
  await send(SEPOLIA.poolManager, (await import("viem")).encodeFunctionData({ abi: poolManagerAbi, functionName: "initialize", args: [key, main.sqrtPriceX96] }));
  log("pool initialised at mainnet tick", main.tick, `($${usdPerEth(priceAt(main.tick)).toFixed(2)})`);
}
const { tick } = await readSlot0(key);

// Inventory and approvals: token -> Permit2 -> PositionManager.
const { encodeFunctionData } = await import("viem");
for (const [t, amt] of [[wethAddr, 1000n * 10n ** 18n], [usdcAddr, 2_000_000n * 10n ** 6n]] as const) {
  await send(t, encodeFunctionData({ abi: erc20, functionName: "mint", args: [me, amt] }));
  await send(t, encodeFunctionData({ abi: erc20, functionName: "approve", args: [SEPOLIA.permit2, maxUint256] }));
  await send(SEPOLIA.permit2, encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [t, SEPOLIA.positionManager, maxUint160, 2n ** 48n - 1n] }));
}
log("inventory minted and approved");

// Two starting positions, both 10% wide (±500 ticks):
//  A "drifted": $20,000 placed when ETH was 15% higher, now well out of range.
//  B "near":    $5,000 sitting just under today's price.
async function mintPosition(label: string, usd: number, tl: number, tu: number) {
  const L = liquidityForUsd(usd, tl, tu, tick);
  const [a0, a1] = amountsFor(L, tl, tu, tick);
  const data = encodeFunctionData({
    abi: posmAbi, functionName: "modifyLiquidities",
    args: [mintCalldata(key, tl, tu, BigInt(Math.floor(L)), BigInt(Math.ceil(a0 * 1.02)) + 1n, BigInt(Math.ceil(a1 * 1.02)) + 1n, me), deadline()],
  });
  const r = await send(SEPOLIA.positionManager, data);
  // The token id comes from the mint's own Transfer log, not a guess made before sending.
  const id = parseEventLogs({ abi: posmAbi, logs: r.logs, eventName: "Transfer" }).find((l) => l.args.from === "0x0000000000000000000000000000000000000000" && l.args.to === me)!.args.id;
  log(`position ${label} #${id}: $${usd} in [${tl}, ${tu}]  tx ${r.transactionHash}`);
  return { label, tokenId: id.toString(), usd, tl, tu, tx: r.transactionHash };
}
const half = 500;
// A sits above the largest swing of the last day, in either direction, so the replay (real path and mirror)
// never reaches it: holding earns nothing, and the only question is whether moving pays.
const w = await fetchWindow(1);
const t0 = w.swaps[0].t;
const swing = Math.max(...w.swaps.map((x) => Math.abs(x.t - t0)));
const centreA = alignDown(tick + swing + half + 200, 10);
log(`last day's largest swing: ${swing} ticks; position A starts ${centreA - half - tick} ticks above the price`);
const A = await mintPosition("A", 20_000, centreA - half, centreA + half);
const topB = alignDown(tick, 10) - 10;
const B = await mintPosition("B", 5_000, topB - 2 * half, topB);

const out = {
  chainId: await pub.getChainId(), fork: isFork, lp: me,
  tWETH: wethAddr, tUSDC: usdcAddr, poolKey: key, initTick: tick,
  mainnetPoolId: MAINNET.poolId, positions: [A, B], at: new Date().toISOString(),
};
const file = isFork ? "deployments/fork.json" : DEPLOY;
if (!existsSync("deployments")) (await import("node:fs")).mkdirSync("deployments");
writeFileSync(file, JSON.stringify(out, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
log("wrote", file);
