import { CHAIN_ID, KYBER_ROUTER, TRADABLE_STOCKS, USDC } from "../config/addresses.js";

/**
 * Privy policy for an agent wallet. Default-deny: there is NO catch-all allow rule
 * (LORA's treasury policy ended with "Allow all wallet actions", which made every other rule moot).
 *
 * The agent wallet may only:
 *   1. approve USDC or a tradable stock, with the Kyber router as spender
 *   2. send a transaction to the Kyber router, with zero ETH value
 * on Base. It cannot transfer tokens or ETH anywhere, so even a leaked key or a bad model output
 * cannot move money out except through a swap.
 *
 * Known gap: the policy can't read the swap's recipient inside Kyber calldata. The executor always
 * builds the route with recipient = the agent wallet, and checks the received amount after the swap.
 */

export type PolicyCondition = Record<string, unknown>;
export type PolicyRule = {
  name: string;
  method: "eth_sendTransaction" | "eth_signTransaction";
  action: "ALLOW";
  conditions: PolicyCondition[];
};

const erc20ApproveAbi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export function approvableTokens(): string[] {
  return [USDC, ...TRADABLE_STOCKS.map((s) => s.address)];
}

export function buildAgentPolicyRules(): PolicyRule[] {
  const onBase: PolicyCondition = {
    field_source: "ethereum_transaction",
    field: "chain_id",
    operator: "eq",
    value: String(CHAIN_ID),
  };
  const noEth: PolicyCondition = {
    field_source: "ethereum_transaction",
    field: "value",
    operator: "eq",
    value: "0",
  };
  const approveToken: PolicyCondition[] = [
    onBase,
    noEth,
    { field_source: "ethereum_transaction", field: "to", operator: "in", value: approvableTokens() },
    {
      field_source: "ethereum_calldata",
      field: "approve.spender",
      operator: "eq",
      value: KYBER_ROUTER,
      abi: erc20ApproveAbi,
    },
  ];
  const swap: PolicyCondition[] = [
    onBase,
    noEth,
    { field_source: "ethereum_transaction", field: "to", operator: "eq", value: KYBER_ROUTER },
  ];

  const rules: PolicyRule[] = [];
  for (const method of ["eth_sendTransaction", "eth_signTransaction"] as const) {
    rules.push({ name: `Approve USDC or stock to Kyber (${method})`, method, action: "ALLOW", conditions: approveToken });
    rules.push({ name: `Swap through Kyber (${method})`, method, action: "ALLOW", conditions: swap });
  }
  return rules;
}
