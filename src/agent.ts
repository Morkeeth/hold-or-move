// The agent: read the position, price HOLD against one bounded move, ask the owner, execute, reconcile.
// Command line: src/cli.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeFunctionData, parseAbi, parseEventLogs, recoverTypedDataAddress, keccak256, type Hex, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { pub, walletFor, loadKey, posmAbi, erc20, readPosition, readSlot0, moveCalldata, poolIdOf, type Position } from "./chain.ts";
import { SEPOLIA, EXEC_RPC } from "./config.ts";
import { snapshot, quoteBest } from "./market.ts";
import { fetchWindow, replayNeutral, type SwapWindow } from "./replay.ts";
import { amountsFor, liquidityForUsd, priceAt, usdOf, usdPerEth, alignDown } from "./math.ts";
import { decide, type Policy } from "./decide.ts";
import { withBrief } from "./llm.ts";
import { resolveAgent, type Identity } from "./ens.ts";

const RECEIPTS = fileURLToPath(new URL("../receipts/", import.meta.url));
const isFork = EXEC_RPC.includes("127.0.0.1") || EXEC_RPC.includes("localhost");
const policy: Policy & { owner: string; agentName?: string; orchestratorName?: string } = JSON.parse(readFileSync(new URL("../policy.json", import.meta.url), "utf8"));
if (policy.horizonHours !== 24) throw new Error("policy.json: horizonHours must be 24; the replay window is one day");
const json = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
const r2 = (x: number) => Math.round(x * 100) / 100;
const ethUsdAt = (tick: number) => usdPerEth(priceAt(tick));

const domain = { name: "Hold or Move", version: "1", chainId: SEPOLIA.chainId, verifyingContract: SEPOLIA.positionManager } as const;
const types = {
  Move: [
    { name: "tokenId", type: "uint256" }, { name: "tickLower", type: "int24" }, { name: "tickUpper", type: "int24" },
    { name: "liquidity", type: "uint256" }, { name: "oldLiquidity", type: "uint256" }, { name: "maxCostCents", type: "uint256" },
    { name: "deadline", type: "uint256" }, { name: "calldataHash", type: "bytes32" },
  ],
} as const;

function windowStats(w: SwapWindow) {
  let vol = 0;
  for (const s of w.swaps) vol += Math.abs(s.a1) / 1e6;
  return {
    fromBlock: w.fromBlock, toBlock: w.toBlock, swaps: w.swaps.length, volumeUsd: Math.round(vol),
    startUsd: r2(ethUsdAt(w.swaps[0].t)), endUsd: r2(ethUsdAt(w.swaps[w.swaps.length - 1].t)), fetchedAt: w.fetchedAt,
  };
}

/**
 * Both keys, by ENS name, resolved now. Refuses unless the agent's name resolves to the sending wallet and the
 * orchestrator's name resolves to the pinned owner in policy.json. Without names in policy.json, returns null.
 */
async function identities(agentAddress: string): Promise<{ agent: Identity; orchestrator: Identity } | null> {
  if (!policy.agentName && !policy.orchestratorName) return null;
  if (!policy.agentName || !policy.orchestratorName) throw new Error("policy.json: set both agentName and orchestratorName, or neither");
  const [agent, orchestrator] = await Promise.all([resolveAgent(policy.agentName), resolveAgent(policy.orchestratorName)]);
  if (agent.address.toLowerCase() !== agentAddress.toLowerCase()) throw new Error(`${agent.name} resolves to ${agent.address}, not this agent ${agentAddress}`);
  if (orchestrator.address.toLowerCase() !== policy.owner.toLowerCase()) throw new Error(`${orchestrator.name} resolves to ${orchestrator.address}, not the owner in policy.json`);
  return { agent, orchestrator };
}

/** GAS_GWEI_OVERRIDE tests the screens on a fork. It is refused on a public chain. */
function gasOverride(): bigint | null {
  const v = process.env.GAS_GWEI_OVERRIDE;
  if (!v) return null;
  const g = Number(v);
  if (!isFinite(g) || g <= 0) throw new Error("GAS_GWEI_OVERRIDE must be a positive number");
  if (!isFork) throw new Error("GAS_GWEI_OVERRIDE is only allowed on a local fork");
  return BigInt(Math.round(g * 1e9));
}

/** This agent prices ETH/USDC-shaped pools: an 18-decimal ERC-20 against a 6-decimal ERC-20. */
async function checkScope(pos: Position) {
  const dec = parseAbi(["function decimals() view returns (uint8)"]);
  if (pos.key.currency0 === "0x0000000000000000000000000000000000000000") throw new Error("native ETH pools are out of scope for this demo");
  const [d0, d1] = await Promise.all([pos.key.currency0, pos.key.currency1].map((a) => pub.readContract({ address: a, abi: dec, functionName: "decimals" })));
  if (d0 !== 18 || d1 !== 6) throw new Error(`pool tokens have ${d0}/${d1} decimals; this agent prices ETH/USDC-shaped pools (18/6)`);
}

/** A read-only look at a position, before any decision. */
export async function peek(tokenId: bigint) {
  const pos = await readPosition(tokenId);
  const slot = await readSlot0(pos.key);
  const t = 2 * Math.log(Number(slot.sqrtPriceX96) / 2 ** 96) / Math.log(1.0001);
  const [h0, h1] = amountsFor(Number(pos.liquidity), pos.tl, pos.tu, t);
  return {
    peek: true,
    position: { tokenId: tokenId.toString(), tickLower: pos.tl, tickUpper: pos.tu, lowUsd: r2(ethUsdAt(pos.tl)), highUsd: r2(ethUsdAt(pos.tu)),
      valueUsd: r2(usdOf(h0, h1, t)), inRange: slot.tick >= pos.tl && slot.tick < pos.tu, eth: h0 / 1e18, usdc: h1 / 1e6, liquidity: pos.liquidity.toString() },
    market: { execUsd: r2(ethUsdAt(t)) },
  };
}

export async function decideFor(tokenId: bigint) {
  const pos: Position = await readPosition(tokenId);
  await checkScope(pos);
  const slot = await readSlot0(pos.key);
  const tick = slot.tick; // integer tick: decides "in range", as v4 does
  const t = 2 * Math.log(Number(slot.sqrtPriceX96) / 2 ** 96) / Math.log(1.0001); // exact price for amounts
  const [main, w] = await Promise.all([snapshot(), fetchWindow(1)]);
  const { ethUsd } = main;
  // GAS_GWEI_OVERRIDE is for testing screens only. Every receipt made with it says so.
  const override = gasOverride();
  const gasPrice = override ?? main.gasPrice;

  // The position today, at the execution pool's price.
  const L = Number(pos.liquidity);
  const [h0, h1] = amountsFor(L, pos.tl, pos.tu, t);
  const valueUsd = usdOf(h0, h1, t);
  const inRange = tick >= pos.tl && tick < pos.tu;

  // The one candidate move: same width, centred on today's price.
  const width = pos.tu - pos.tl;
  const ntl = alignDown(tick - width / 2, pos.key.tickSpacing);
  const ntu = ntl + width;

  // Projected fees on the replayed mainnet path, same path for both ranges.
  const hold = replayNeutral(w, valueUsd, pos.tl, pos.tu, t);

  // The swap a real LP needs to fit the new range, sized to this position, quoted on mainnet.
  const [u0, u1] = amountsFor(1, ntl, ntu, t);
  const p = priceAt(t);
  const target0 = (u0 * p) / (u0 * p + u1); // share of value the new range holds in ETH
  const surplus1 = h0 * p - target0 * (h0 * p + h1); // in raw USDC units; > 0 means sell ETH
  const sellEth = surplus1 > 0;
  const amountIn = BigInt(Math.floor(sellEth ? surplus1 / p : -surplus1));
  let swap = { sellEth, amountIn: 0n, amountOut: 0n, costUsd: 0, gasUnits: 0n, inUsd: 0, outUsd: 0, venue: "none needed" };
  if (amountIn > 0n && Number(amountIn) > (sellEth ? 1e12 : 1e4)) {
    const q = await quoteBest(sellEth, amountIn, main.block);
    // Cost against the chosen venue's own price, so a gap between pools is not counted as gain or loss.
    const inUsd = sellEth ? (Number(amountIn) / 1e18) * q.midEthUsd : Number(amountIn) / 1e6;
    const outUsd = sellEth ? Number(q.amountOut) / 1e6 : (Number(q.amountOut) / 1e18) * q.midEthUsd;
    swap = { sellEth, amountIn, amountOut: q.amountOut, costUsd: Math.max(0, inUsd - outUsd), gasUnits: q.gasEstimate, inUsd, outUsd, venue: q.venue };
  }

  // The move itself, built and gas-estimated against the real PositionManager on the execution chain.
  const valueAfter = valueUsd - swap.costUsd;
  const move = replayNeutral(w, valueAfter, ntl, ntu, t); // the liquidity actually minted, after the swap
  const newL = liquidityForUsd(valueAfter, ntl, ntu, t);
  const [n0, n1] = amountsFor(newL, ntl, ntu, t);
  const plan = {
    tokenId: tokenId.toString(), tickLower: ntl, tickUpper: ntu,
    liquidity: BigInt(Math.floor(newL * 0.999)).toString(),
    min0: BigInt(Math.floor(h0 * 0.99)).toString(), min1: BigInt(Math.floor(h1 * 0.99)).toString(),
    max0: (BigInt(Math.ceil(n0 * 1.01)) + 1n).toString(), max1: (BigInt(Math.ceil(n1 * 1.01)) + 1n).toString(),
  };
  const lp = walletFor("agent").account.address;
  const planDeadline = Math.floor(Date.now() / 1000) + 3600;
  const data = buildMove(pos, plan, planDeadline, lp);
  let moveGas: bigint, gasEstimated = true;
  try { moveGas = await pub.estimateGas({ account: lp, to: SEPOLIA.positionManager, data }); }
  catch { moveGas = 360_000n; gasEstimated = false; } // a HOLD must not depend on the move being sendable
  const gasUnits = moveGas + swap.gasUnits;
  const gasUsd = (Number(gasUnits) * Number(gasPrice) / 1e18) * ethUsd;

  const d = decide({ holdFeesUsd: hold.feesUsd, moveFeesUsd: move.feesUsd, swapCostUsd: swap.costUsd, gasUsd, policy });
  if (d.verdict === "MOVE" && !gasEstimated) { // never ask the owner to sign a move the chain refuses
    d.verdict = "HOLD";
    d.reason = "The move would pay, but it failed a dry run on the chain, so the agent cannot send it. Holding.";
  }

  const id = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${tokenId}`;
  const receipt: any = {
    id, createdAt: new Date().toISOString(),
    status: d.verdict === "MOVE" ? "AWAITING_APPROVAL" : "HOLD",
    chain: { name: isFork ? "Sepolia fork" : "Sepolia", id: SEPOLIA.chainId, fork: isFork, explorer: SEPOLIA.explorer },
    policy,
    position: {
      tokenId: tokenId.toString(), owner: pos.owner, poolId: poolIdOf(pos.key), tickLower: pos.tl, tickUpper: pos.tu,
      lowUsd: r2(ethUsdAt(pos.tl)), highUsd: r2(ethUsdAt(pos.tu)), valueUsd: r2(valueUsd), inRange,
      eth: h0 / 1e18, usdc: h1 / 1e6,
    },
    market: { source: "Uniswap v4 ETH/USDC 0.05%, Ethereum mainnet", ethUsd: r2(ethUsd), mainnetTick: main.tick, mainnetBlock: main.block.toString(), execTick: tick, execUsd: r2(ethUsdAt(tick)), gasGwei: Number(gasPrice) / 1e9, window: windowStats(w) },
    hold: { feesUsd: r2(hold.feesUsd), inRangeShare: hold.inRangeShare, ifTrendRepeats: r2(hold.up), ifTrendReverses: r2(hold.down) },
    move: { tickLower: ntl, tickUpper: ntu, lowUsd: r2(ethUsdAt(ntl)), highUsd: r2(ethUsdAt(ntu)), feesUsd: r2(move.feesUsd), inRangeShare: move.inRangeShare, ifTrendRepeats: r2(move.up), ifTrendReverses: r2(move.down) },
    swap: { sell: sellEth ? "ETH" : "USDC", amountIn: sellEth ? Number(swap.amountIn) / 1e18 : Number(swap.amountIn) / 1e6, receive: sellEth ? Number(swap.amountOut) / 1e6 : Number(swap.amountOut) / 1e18, inUsd: r2(swap.inUsd), outUsd: r2(swap.outUsd), costUsd: r2(swap.costUsd), venue: swap.venue, quotedAtBlock: main.block.toString(), quotedOn: "Ethereum mainnet quoter, eth_call (not executed)", executed: false },
    gas: { source: override ? "set by hand for testing" : "mainnet, live", estimated: gasEstimated, moveUnits: moveGas.toString(), swapUnits: swap.gasUnits.toString(), gwei: Number(gasPrice) / 1e9, usd: r2(gasUsd), estimatedOn: isFork ? "Sepolia fork" : "Sepolia" },
    decision: { ...d, gainUsd: r2(d.gainUsd), costUsd: r2(d.costUsd), netUsd: r2(d.netUsd), paybackHours: d.paybackHours === null ? null : r2(d.paybackHours) },
    plan: d.verdict === "MOVE" ? {
      ...plan, oldLiquidity: pos.liquidity.toString(), recipient: lp,
      maxCostCents: Math.ceil(d.costUsd * 100 * 1.5), deadline: planDeadline, calldataHash: keccak256(data),
      inventory: { note: "On Sepolia the LP wallet's own tokens stand in for the swap. The wallet tops up what the burn does not return.", needEth: Math.max(0, n0 - h0) / 1e18, needUsdc: Math.max(0, n1 - h1) / 1e6 },
    } : null,
  };
  save(receipt); // the verdict and plan are final here
  // The admin note runs only now, on the saved receipt. It adds fields; it changes none.
  const note = await withBrief(receipt);
  const fresh = load(receipt.id); // re-read: an approval may have landed while the note was written
  fresh.ai = note.ai; fresh.data = note.data;
  save(fresh);
  return fresh;
}

function buildMove(pos: Position, plan: any, dl: number, recipient: Address): Hex {
  return encodeFunctionData({
    abi: posmAbi, functionName: "modifyLiquidities",
    args: [moveCalldata({ key: pos.key, burnId: BigInt(plan.tokenId), min0: BigInt(plan.min0), min1: BigInt(plan.min1), tl: plan.tickLower, tu: plan.tickUpper, L: BigInt(plan.liquidity), max0: BigInt(plan.max0), max1: BigInt(plan.max1), owner: recipient }), BigInt(dl)],
  });
}

export function save(r: any) {
  if (!existsSync(RECEIPTS)) mkdirSync(RECEIPTS, { recursive: true });
  writeFileSync(`${RECEIPTS}${r.id}.json`, json(r));
}
export function load(id: string) {
  if (!/^[0-9A-Za-z-]{1,64}$/.test(id)) throw new Error("bad receipt id");
  return JSON.parse(readFileSync(`${RECEIPTS}${id}.json`, "utf8"));
}

const moveMessage = (plan: any) => ({
  tokenId: BigInt(plan.tokenId), tickLower: plan.tickLower, tickUpper: plan.tickUpper,
  liquidity: BigInt(plan.liquidity), oldLiquidity: BigInt(plan.oldLiquidity), maxCostCents: BigInt(plan.maxCostCents),
  deadline: BigInt(plan.deadline), calldataHash: plan.calldataHash as Hex,
});

/** The owner's approval: an EIP-712 signature over the exact plan. In the demo the owner key is local. */
export async function approve(id: string) {
  const r = load(id);
  if (r.status !== "AWAITING_APPROVAL") throw new Error(`nothing to approve: status ${r.status}`);
  const owner = privateKeyToAccount(loadKey("owner"));
  const ids = await identities(r.plan.recipient); // the orchestrator signs only for the agent its name points to
  if (ids && ids.orchestrator.address.toLowerCase() !== owner.address.toLowerCase()) throw new Error(`${ids.orchestrator.name} does not resolve to this signing key`);
  const signature = await owner.signTypedData({ domain, types, primaryType: "Move", message: moveMessage(r.plan) });
  r.approval = { signer: owner.address, signature, at: new Date().toISOString(), ...(ids ? { identity: ids } : {}) };
  r.status = "APPROVED";
  save(r);
  return r;
}

export async function execute(id: string) {
  const r = load(id);
  if (r.status !== "APPROVED") throw new Error(`not approved: status ${r.status}`);
  const signer = await recoverTypedDataAddress({ domain, types, primaryType: "Move", message: moveMessage(r.plan), signature: r.approval.signature as Hex });
  if (signer.toLowerCase() !== policy.owner.toLowerCase()) throw new Error(`approval signed by ${signer}, not the owner ${policy.owner}`);
  if (Date.now() / 1000 > r.plan.deadline) throw new Error("approval expired");
  const ids = await identities(walletFor("agent").account.address); // names resolved now, at send time
  if (ids && ids.orchestrator.address.toLowerCase() !== signer.toLowerCase()) throw new Error(`approval not signed by ${ids.orchestrator.name}`);

  // Refuse if the position changed since the owner looked at it.
  const pos = await readPosition(BigInt(r.plan.tokenId));
  if (pos.tl !== r.position.tickLower || pos.tu !== r.position.tickUpper || pos.liquidity.toString() !== r.plan.oldLiquidity)
    throw new Error("position changed since approval");

  // The transaction must be byte for byte the one the owner signed.
  const wallet = walletFor("agent");
  const p = r.plan;
  if (wallet.account.address !== p.recipient) throw new Error("recipient differs from the signed plan");
  const data = buildMove(pos, p, p.deadline, p.recipient);
  if (keccak256(data) !== p.calldataHash) throw new Error("calldata differs from the signed plan");

  // Cost cap: re-price gas now and refuse above the signed limit.
  const fresh = await snapshot();
  const gasNow = await pub.estimateGas({ account: wallet.account, to: SEPOLIA.positionManager, data });
  const ov = gasOverride();
  const gp = ov !== null ? Number(ov) : Number(fresh.gasPrice);
  const costNow = r.swap.costUsd + ((Number(gasNow) + Number(r.gas.swapUnits)) * gp / 1e18) * fresh.ethUsd;
  if (costNow * 100 > p.maxCostCents) throw new Error(`cost now ${costNow.toFixed(2)} is above the signed limit`);

  const before = await balances(pos, wallet.account.address);
  const hash = await wallet.sendTransaction({ to: SEPOLIA.positionManager, data });
  // Everything the reconcile needs is saved with the hash, so a timeout or a lagging node cannot lose the move.
  r.status = "SUBMITTED";
  r.execution = { tx: hash, sentAt: new Date().toISOString(), before: before.map(String), costCheckUsd: r2(costNow), ...(ids ? { identity: ids } : {}) };
  save(r);
  return finishMined(r);
}

const balances = (pos: Position, who: Address) =>
  Promise.all([pos.key.currency0, pos.key.currency1].map((a) => pub.readContract({ address: a, abi: erc20, functionName: "balanceOf", args: [who] })));

/** Read with retries: a public RPC can answer from a node a block behind the receipt. */
async function settled<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await f(); } catch (e) { if (i >= 5) throw e; await new Promise((ok) => setTimeout(ok, 3000)); }
  }
}

/** Finish a sent move: wait for its receipt, read the new position, reconcile quoted against mined. */
async function finishMined(r: any) {
  const p = r.plan, hash = r.execution.tx as Hex;
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
  if (rc.status !== "success") { r.status = "REVERTED"; save(r); throw new Error(`move reverted: ${hash}`); }
  const minted = parseEventLogs({ abi: posmAbi, logs: rc.logs, eventName: "Transfer" }).find((l) => l.args.from === "0x0000000000000000000000000000000000000000");
  const newId = minted!.args.id;
  const np = await settled(async () => { // a node a block behind returns an empty range for a fresh token
    const x = await readPosition(newId);
    if (x.tl === x.tu || x.liquidity === 0n) throw new Error(`position #${newId} not readable yet`);
    return x;
  });
  const before = r.execution.before?.map((x: string) => BigInt(x));
  const after = await settled(() => balances(np, p.recipient));
  // Same mainnet gas price and ETH price as the quote, so the only thing that changes is the gas actually used.
  const minedGasUsd = ((Number(rc.gasUsed) + Number(r.gas.swapUnits)) * r.gas.gwei / 1e9) * r.market.ethUsd;
  const { before: _b, ...sent } = r.execution;
  r.execution = {
    ...sent, block: rc.blockNumber.toString(), gasUsed: rc.gasUsed.toString(),
    gasPaidSepoliaEth: Number(rc.gasUsed * rc.effectiveGasPrice) / 1e18,
    walletDelta: before ? { eth: Number(after[0] - before[0]) / 1e18, usdc: Number(after[1] - before[1]) / 1e6 } : null,
    newTokenId: newId.toString(), newTickLower: np.tl, newTickUpper: np.tu, newLiquidity: np.liquidity.toString(),
    oldBurned: true, minedAt: new Date().toISOString(),
  };
  r.reconcile = {
    gasUnitsQuoted: r.gas.moveUnits, gasUnitsMined: rc.gasUsed.toString(),
    liquidityPlanned: p.liquidity, liquidityMined: np.liquidity.toString(),
    rangeMatches: np.tl === p.tickLower && np.tu === p.tickUpper,
    costQuotedUsd: r.decision.costUsd, costMinedUsd: r2(r.swap.costUsd + minedGasUsd),
    note: "Mined cost = gas the move actually used plus the quoted swap gas, both at the quote's mainnet gas price, plus the quoted swap cost. The swap is priced on mainnet, not executed on Sepolia.",
  };
  r.status = "MINED";
  save(r);
  return r;
}

/** Finish a move that was sent but not reconciled. It never sends anything. */
export async function resume(id: string) {
  const r = load(id);
  if (r.status !== "SUBMITTED") throw new Error(`nothing to resume: status ${r.status}`);
  return finishMined(r);
}
