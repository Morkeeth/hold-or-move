// Every address below was checked for deployed code on 4 Dec 2026 (cast codesize).
import type { Address, Hex } from "viem";

export const MAINNET_RPC = process.env.MAINNET_RPC ?? "https://ethereum-rpc.publicnode.com";
export const SEPOLIA_RPC = process.env.SEPOLIA_RPC ?? "https://ethereum-sepolia-rpc.publicnode.com";
/** Where the move is executed: a Sepolia fork (anvil) or Sepolia itself. */
export const EXEC_RPC = process.env.EXEC_RPC ?? "http://127.0.0.1:8545";

export const MAINNET = {
  poolManager: "0x000000000004444c5dc75cB358380D2e3dE08A90" as Address,
  stateView: "0x7ffe42c4a5deea5b0fec41c94c136cf115597227" as Address,
  quoter: "0x52f0e24d1c21c8a0cb1e5a5dd6198556bd9e1203" as Address,
  usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as Address,
  /** ETH/USDC, 0.05%, tick spacing 10, no hook. id = keccak(abi.encode(key)). */
  poolId: "0x21c67e77068de97969ba93d4aab21826d33ca12bb9f565d8496e8fda8a82ca27" as Hex,
  fee: 500,
  tickSpacing: 10,
};

export const SEPOLIA = {
  chainId: 11155111,
  poolManager: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543" as Address,
  stateView: "0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c" as Address,
  positionManager: "0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4" as Address,
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address,
  create2Deployer: "0x4e59b44847b379578588920cA78FbF26c0B4956C" as Address,
  explorer: "https://sepolia.etherscan.io",
};

/** Token decimals mirror mainnet ETH/USDC so ticks and prices match one to one. */
export const DEC0 = 18;
export const DEC1 = 6;
export const POOL_FEE = 500;
export const TICK_SPACING = 10;
