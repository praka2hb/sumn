import "dotenv/config";
import { createPublicClient, erc20Abi, http, type Address } from "viem";
import { base } from "viem/chains";

export const rpcUrl = () => process.env.BASE_RPC_URL || "https://mainnet.base.org";

export const publicClient = createPublicClient({ chain: base, transport: http(rpcUrl()) });

export async function erc20Balance(token: Address, owner: Address): Promise<bigint> {
  return publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
}

export async function erc20Allowance(token: Address, owner: Address, spender: Address): Promise<bigint> {
  return publicClient.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, spender],
  });
}
