import { CHAIN_ID, KYBER_ROUTER, TRADABLE_STOCKS, USDC } from "../config/addresses.js";

/**
 * Privy policy for an agent wallet. Default-deny: there is NO catch-all allow rule
 * (LORA's treasury policy ended with "Allow all wallet actions", which made every other rule moot).
 *
 * The agent wallet may only:
 *   1. approve USDC or a tradable stock, with the Kyber router as spender
 *   2. send a transaction to the Kyber router, with zero ETH value
 *   3. sign an x402 USDC payment authorization to Venice (its own inference), <= $25 each
 * on Base. It cannot transfer tokens or ETH anywhere, so even a leaked key or a bad model output
 * cannot move money out except through a swap.
 *
 * Known gap: the policy can't read the swap's recipient inside Kyber calldata. The executor always
 * builds the route with recipient = the agent wallet, and checks the received amount after the swap.
 */

export type PolicyCondition = Record<string, unknown>;
export type PolicyRule = {
  name: string;
  method: "eth_sendTransaction" | "eth_signTransaction" | "eth_signTypedData_v4";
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
  rules.push({ name: "Pay Venice for inference via x402", method: "eth_signTypedData_v4", action: "ALLOW", conditions: veniceX402Conditions() });
  return rules;
}

/** EIP-3009 TransferWithAuthorization: the message type x402 uses for USDC payments. */
export const TRANSFER_WITH_AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/** Venice's x402 payee on Base (from its /x402/top-up challenge, 2026-11-25). */
export const VENICE_PAY_TO = "0x2670b922ef37c7df47158725c0cc407b5382293f";
/** Largest single x402 payment the wallet will sign: $25 USDC. Venice's top-up is $5. */
export const MAX_X402_PAYMENT_UNITS = "25000000";

/**
 * x402 typed-data signing, limited to: USDC on Base, paying Venice only, at most $25 per signature.
 * The SIWE identity header (personal_sign) isn't a Privy policy method; verify on first live wallet
 * that Privy allows it under this policy.
 */
function veniceX402Conditions(): PolicyCondition[] {
  const typed_data = {
    primary_type: "TransferWithAuthorization",
    types: { TransferWithAuthorization: [...TRANSFER_WITH_AUTHORIZATION_TYPES.TransferWithAuthorization] },
  };
  return [
    { field_source: "ethereum_typed_data_domain", field: "chainId", operator: "eq", value: String(CHAIN_ID) },
    { field_source: "ethereum_typed_data_domain", field: "verifyingContract", operator: "eq", value: USDC },
    { field_source: "ethereum_typed_data_message", typed_data, field: "to", operator: "eq", value: VENICE_PAY_TO },
    { field_source: "ethereum_typed_data_message", typed_data, field: "value", operator: "lte", value: MAX_X402_PAYMENT_UNITS },
  ];
}
