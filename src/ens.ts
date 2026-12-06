// ENS identity for the two keys in a move. Each name resolves to the key that acts and carries its role.
// The agent sends only from the address its name resolves to. A move counts as approved only if the
// signer is also the address the approver's name resolves to. Names are resolved live, at the moment of use,
// through the ENS Universal Resolver.
import { type Address } from "viem";
import { normalize } from "viem/ens";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { EXEC_RPC } from "./config.ts";

/** ENSv2 on Sepolia, from docs.ens.domains/learn/deployments (read 6 Dec 2026). */
export const ENS = {
  registrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3" as Address, // ETHRegistrar
  factory: "0xda70306c98e97ece36f997a21368e53298572991" as Address, // VerifiableFactory
  resolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c" as Address, // PermissionedResolverImpl
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe" as Address, // UpgradableUniversalResolverProxy
  paymentToken: "0x240b0316df57887dbbe58b586508b19e633a14aa" as Address, // MockUSDC, the test rent token
  app: "https://sepolia.app.ens.domains",
};

/** No CCIP-Read: a resolver cannot make this agent fetch an arbitrary URL. */
const pub = createPublicClient({ chain: sepolia, transport: http(EXEC_RPC, { timeout: 60_000 }), ccipRead: false });

export type { Identity } from "./identity.ts";
import type { Identity } from "./identity.ts";

export async function resolveAgent(name: string): Promise<Identity> {
  const n = normalize(name);
  const [address, role] = await Promise.all([
    pub.getEnsAddress({ name: n, universalResolverAddress: ENS.universalResolver }),
    pub.getEnsText({ name: n, key: "role", universalResolverAddress: ENS.universalResolver }),
  ]);
  if (!address) throw new Error(`${name} resolves to no address`);
  return { name: n, address, role: role ?? "" };
}
