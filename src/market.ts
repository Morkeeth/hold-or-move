// Live reads from the real market, all pinned to one mainnet block:
// the ETH/USDC v4 pool price, the best Uniswap quote (v4 pool or v3 0.05% pool) and the gas price.
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";
import { MAINNET, MAINNET_RPC } from "./config.ts";

export const mainnetClient = createPublicClient({ chain: mainnet, transport: http(MAINNET_RPC, { timeout: 30_000 }) });

const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const QUOTER_V3 = "0x61fFE014bA17989E743c5F6cB21bF9697530B21e";
const V3_POOL = "0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640"; // USDC/WETH 0.05%
const v3PoolAbi = parseAbi(["function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)"]);
const stateView = parseAbi(["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)"]);
const quoterV4 = parseAbi([
  "function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut,uint256 gasEstimate)",
]);
const quoterV3 = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)",
]);

export type Snapshot = { block: bigint; sqrtPriceX96: bigint; tick: number; ethUsd: number; gasPrice: bigint };

/** Mainnet state at one block: price from the v4 pool's sqrtPrice, and the gas price. */
export async function snapshot(): Promise<Snapshot> {
  const block = await mainnetClient.getBlockNumber();
  const [[sqrtPriceX96, tick], gasPrice] = await Promise.all([
    mainnetClient.readContract({ address: MAINNET.stateView, abi: stateView, functionName: "getSlot0", args: [MAINNET.poolId], blockNumber: block }),
    mainnetClient.getGasPrice(),
  ]);
  const raw = (Number(sqrtPriceX96) / 2 ** 96) ** 2; // raw USDC per raw ETH
  return { block, sqrtPriceX96, tick: Number(tick), ethUsd: raw * 1e12, gasPrice };
}

export async function mainnetSlot0() {
  const s = await snapshot();
  return { sqrtPriceX96: s.sqrtPriceX96, tick: s.tick };
}
export const mainnetGasPrice = () => mainnetClient.getGasPrice();

export type Quote = { venue: string; amountOut: bigint; gasEstimate: bigint; midEthUsd: number };

/** Exact-input quote on two fixed pools, Uniswap v4 ETH/USDC 0.05% and v3 WETH/USDC 0.05%, at one block.
 *  The larger output wins. Gas differences between the two are small next to the swap and are not ranked. */
export async function quoteBest(sellEth: boolean, amountIn: bigint, block: bigint): Promise<Quote> {
  const zero = "0x0000000000000000000000000000000000000000" as const;
  const v4Mid = mainnetClient.readContract({ address: MAINNET.stateView, abi: stateView, functionName: "getSlot0", args: [MAINNET.poolId], blockNumber: block })
    .then(([sq]) => (Number(sq) / 2 ** 96) ** 2 * 1e12); // ETH is token0
  const v3Mid = mainnetClient.readContract({ address: V3_POOL, abi: v3PoolAbi, functionName: "slot0", blockNumber: block })
    .then(([sq]) => 1e12 / (Number(sq) / 2 ** 96) ** 2); // USDC is token0, WETH token1
  const v4q = mainnetClient.simulateContract({
    address: MAINNET.quoter, abi: quoterV4, functionName: "quoteExactInputSingle", blockNumber: block,
    args: [{ poolKey: { currency0: zero, currency1: MAINNET.usdc, fee: MAINNET.fee, tickSpacing: MAINNET.tickSpacing, hooks: zero }, zeroForOne: sellEth, exactAmount: amountIn, hookData: "0x" }],
  });
  // each venue's quote and price read succeed or fail together, so one flaky venue cannot abort the other
  const v4 = Promise.all([v4q, v4Mid]).then(([{ result }, mid]) => ({ venue: "Uniswap v4 ETH/USDC 0.05%", amountOut: result[0], gasEstimate: result[1], midEthUsd: mid }));
  const v3q = mainnetClient.simulateContract({
    address: QUOTER_V3, abi: quoterV3, functionName: "quoteExactInputSingle", blockNumber: block,
    args: [{ tokenIn: sellEth ? WETH : MAINNET.usdc, tokenOut: sellEth ? MAINNET.usdc : WETH, amountIn, fee: 500, sqrtPriceLimitX96: 0n }],
  });
  const v3 = Promise.all([v3q, v3Mid]).then(([{ result }, mid]) => ({ venue: "Uniswap v3 WETH/USDC 0.05%", amountOut: result[0], gasEstimate: result[3], midEthUsd: mid }));
  const got = (await Promise.allSettled([v4, v3])).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (got.length === 0) throw new Error("no Uniswap quote available");
  return got.reduce((a, b) => (b.amountOut > a.amountOut ? b : a));
}
