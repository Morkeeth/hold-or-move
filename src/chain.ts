// Uniswap v4 on the execution chain (Sepolia, or an anvil fork of it).
// Everything goes through the official v4 PositionManager. No hook, no vault, no custom contract.
import { readFileSync } from "node:fs";
import {
  createPublicClient, createWalletClient, http, encodeAbiParameters, encodePacked, keccak256,
  parseAbi, getContractAddress, maxUint160, maxUint256, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { EXEC_RPC, SEPOLIA, POOL_FEE, TICK_SPACING } from "./config.ts";

export const pub = createPublicClient({ chain: sepolia, transport: http(EXEC_RPC, { timeout: 60_000 }) });

export function loadKey(name: "agent" | "owner"): Hex {
  const j = JSON.parse(readFileSync(new URL(`../secrets/${name}.json`, import.meta.url), "utf8"));
  return j[0].private_key as Hex;
}
export const walletFor = (name: "agent" | "owner") =>
  createWalletClient({ chain: sepolia, transport: http(EXEC_RPC, { timeout: 60_000 }), account: privateKeyToAccount(loadKey(name)) });

export const erc20 = parseAbi([
  "function mint(address,uint256)",
  "function approve(address,uint256) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function symbol() view returns (string)",
]);
export const permit2Abi = parseAbi(["function approve(address token,address spender,uint160 amount,uint48 expiration)"]);
const keyTuple = "(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)";
export const poolManagerAbi = parseAbi([`function initialize(${keyTuple} key,uint160 sqrtPriceX96) returns (int24)`]);
export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96,int24 tick,uint24 protocolFee,uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128)",
]);
export const posmAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData,uint256 deadline) payable",
  "function nextTokenId() view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  `function getPoolAndPositionInfo(uint256 tokenId) view returns (${keyTuple} poolKey,uint256 info)`,
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "event Transfer(address indexed from,address indexed to,uint256 indexed id)",
]);

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
export const ZERO = "0x0000000000000000000000000000000000000000" as Address;

export const poolKeyOf = (t0: Address, t1: Address): PoolKey => ({
  currency0: t0, currency1: t1, fee: POOL_FEE, tickSpacing: TICK_SPACING, hooks: ZERO,
});
export function poolIdOf(k: PoolKey): Hex {
  return keccak256(encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
    [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
  ));
}

// ---- PositionManager action encoding (v4-periphery Actions.sol, read 4 Dec 2026) ----
const A = { MINT_POSITION: 0x02, BURN_POSITION: 0x03, SETTLE_PAIR: 0x0d, CLOSE_CURRENCY: 0x12 } as const;
const keyParam = {
  type: "tuple", components: [
    { name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" },
  ],
} as const;

function unlockData(actions: number[], params: Hex[]): Hex {
  const packed = encodePacked(actions.map(() => "uint8" as const), actions);
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [packed, params]);
}
function mintParam(k: PoolKey, tl: number, tu: number, L: bigint, max0: bigint, max1: bigint, owner: Address): Hex {
  return encodeAbiParameters(
    [keyParam, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }],
    [k, tl, tu, L, max0, max1, owner, "0x"],
  );
}
const burnParam = (id: bigint, min0: bigint, min1: bigint): Hex =>
  encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [id, min0, min1, "0x"]);
const pairParam = (k: PoolKey): Hex => encodeAbiParameters([{ type: "address" }, { type: "address" }], [k.currency0, k.currency1]);
const currencyParam = (c: Address): Hex => encodeAbiParameters([{ type: "address" }], [c]);

export const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 1800);

/** Calldata for a fresh position. */
export function mintCalldata(k: PoolKey, tl: number, tu: number, L: bigint, max0: bigint, max1: bigint, owner: Address): Hex {
  return unlockData([A.MINT_POSITION, A.SETTLE_PAIR], [mintParam(k, tl, tu, L, max0, max1, owner), pairParam(k)]);
}

/**
 * The bounded move, in one PositionManager call: burn the old position (with minimum amounts out),
 * mint the new range (with maximum amounts in), then settle or collect what is left in each token.
 */
export function moveCalldata(p: {
  key: PoolKey; burnId: bigint; min0: bigint; min1: bigint;
  tl: number; tu: number; L: bigint; max0: bigint; max1: bigint; owner: Address;
}): Hex {
  return unlockData(
    [A.BURN_POSITION, A.MINT_POSITION, A.CLOSE_CURRENCY, A.CLOSE_CURRENCY],
    [burnParam(p.burnId, p.min0, p.min1), mintParam(p.key, p.tl, p.tu, p.L, p.max0, p.max1, p.owner),
      currencyParam(p.key.currency0), currencyParam(p.key.currency1)],
  );
}

export type Position = { tokenId: bigint; key: PoolKey; tl: number; tu: number; liquidity: bigint; owner: Address };

export async function readPosition(tokenId: bigint): Promise<Position> {
  const [[key, info], liquidity, owner] = await Promise.all([
    pub.readContract({ address: SEPOLIA.positionManager, abi: posmAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
    pub.readContract({ address: SEPOLIA.positionManager, abi: posmAbi, functionName: "getPositionLiquidity", args: [tokenId] }),
    pub.readContract({ address: SEPOLIA.positionManager, abi: posmAbi, functionName: "ownerOf", args: [tokenId] }),
  ]);
  // PositionInfo layout: poolId(200) | tickUpper(24) at bit 32 | tickLower(24) at bit 8 | hasSubscriber(8)
  const s24 = (x: bigint) => { const v = Number(x & 0xffffffn); return v >= 0x800000 ? v - 0x1000000 : v; };
  return { tokenId, key: key as PoolKey, tl: s24(info >> 8n), tu: s24(info >> 32n), liquidity, owner };
}

export async function readSlot0(k: PoolKey) {
  const [sqrtPriceX96, tick] = await pub.readContract({ address: SEPOLIA.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolIdOf(k)] });
  return { sqrtPriceX96, tick };
}

/** CREATE2 address through the canonical deployer, so token order can be chosen before deploying. */
export function create2Address(salt: Hex, initCode: Hex): Address {
  return getContractAddress({ from: SEPOLIA.create2Deployer, salt, bytecode: initCode, opcode: "CREATE2" });
}
export { maxUint160, maxUint256 };
