import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { recoverTypedDataAddress, verifyMessage, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { agentFromTemplate } from "../src/agent/templates.js";
import { portfolioOf } from "../src/agent/portfolio.js";
import type { Agent } from "../src/agent/types.js";
import { USDC } from "../src/config/addresses.js";
import { parseBalance, siweHeader, veniceTopUp } from "../src/venice/client.js";
import { ensureVeniceCredits, usesVenice, type FundingDeps } from "../src/venice/funding.js";
import { veniceModel } from "../src/venice/model.js";
import { buildAgentPolicyRules, TRANSFER_WITH_AUTHORIZATION_TYPES, VENICE_PAY_TO } from "../src/wallet/policy.js";
import type { AgentSigner } from "../src/wallet/signer.js";
import { agents, expenses, narrator, useMemoryDb } from "../src/store/db.js";

const account = privateKeyToAccount(generatePrivateKey());
const signer: AgentSigner = {
  address: account.address,
  signMessage: (message) => account.signMessage({ message }),
  signTypedData: (args) => account.signTypedData(args as never),
};

const challenge = (over: Record<string, unknown> = {}) => ({
  x402Version: 2,
  accepts: [{ scheme: "exact", network: "eip155:8453", asset: USDC.toLowerCase(), amount: "5000000", payTo: VENICE_PAY_TO, maxTimeoutSeconds: 300, extra: { name: "USD Coin", version: "2" }, ...over }],
});

type Call = { url: string; init?: RequestInit };
function fakeFetch(handler: (c: Call, n: number) => Response): typeof fetch & { calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const c = { url: String(url), init };
    calls.push(c);
    return handler(c, calls.length);
  }) as typeof fetch & { calls: Call[] };
  f.calls = calls;
  return f;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let agent: Agent;
beforeEach(() => {
  useMemoryDb();
  agent = { ...agentFromTemplate("earnings-sniper"), wallet: { walletId: "w1", address: account.address, policyId: "p1" } };
  agents.save(agent);
});
afterEach(() => {
  delete process.env.AGENT_PROVIDER;
});

test("SIWE header: Venice's message, signed by the agent wallet, verifiable", async () => {
  const h = JSON.parse(Buffer.from(await siweHeader(signer, "https://api.venice.ai/api/v1/chat/completions"), "base64").toString("utf8"));
  assert.equal(h.address, account.address);
  assert.equal(h.chainId, 8453);
  assert.match(h.message, /^api\.venice\.ai wants you to sign in with your Ethereum account:/);
  assert.match(h.message, /URI: https:\/\/api\.venice\.ai\/api\/v1\/chat\/completions/);
  assert.ok(await verifyMessage({ address: account.address, message: h.message, signature: h.signature }));
});

test("x402 top-up: answers the 402 with a valid EIP-3009 authorization in Venice's envelope", async () => {
  const f = fakeFetch((c, n) => (n === 1 ? json(challenge(), 402) : json({ data: { amountCredited: 5, newBalance: 5.4, paymentId: "pay_1" } })));
  const t = await veniceTopUp(signer, f, { usdc: USDC, now: Date.parse("2026-11-25T12:00:00Z") });
  assert.deepEqual(t, { creditedUsd: 5, balanceUsd: 5.4, paymentId: "pay_1", paidUsd: 5 });
  const headers = f.calls[1].init?.headers as Record<string, string>;
  assert.equal(headers["X-402-Payment"], headers["PAYMENT-SIGNATURE"]);
  const p = JSON.parse(Buffer.from(headers["X-402-Payment"], "base64").toString("utf8"));
  assert.equal(p.x402Version, 2);
  assert.equal(p.scheme, "exact");
  assert.equal(p.network, "base", "x402 network name, not CAIP-2");
  const a = p.payload.authorization;
  assert.equal(a.to.toLowerCase(), VENICE_PAY_TO);
  assert.equal(a.value, "5000000");
  const recovered = await recoverTypedDataAddress({
    domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: USDC },
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce as Hex },
    signature: p.payload.signature,
  });
  assert.equal(recovered, account.address);
});

test("x402 top-up refuses before signing: wrong payee, wrong asset, or over $25", async () => {
  for (const [over, re] of [
    [{ payTo: "0x000000000000000000000000000000000000dEaD" }, /unexpected payee/],
    [{ asset: "0x4200000000000000000000000000000000000006" }, /unexpected asset/],
    [{ amount: "26000000" }, /over the \$25 cap/],
  ] as const) {
    let signed = false;
    const s: AgentSigner = { ...signer, signTypedData: async () => ((signed = true), "0x" as Hex) };
    await assert.rejects(veniceTopUp(s, fakeFetch(() => json(challenge(over), 402)), { usdc: USDC }), re);
    assert.equal(signed, false, "never signs a bad challenge");
  }
});

function deps(o: Partial<{ balance: number; usdc: number; topUpFails: boolean }> = {}): FundingDeps & { topUps: number } {
  const d = {
    topUps: 0,
    signer,
    now: () => Date.parse("2026-11-25T15:00:00Z"),
    balance: async () => o.balance ?? 0.2,
    usdcBalance: async () => o.usdc ?? 20,
    topUp: async () => {
      d.topUps++;
      if (o.topUpFails) throw new Error("facilitator rejected");
      return { creditedUsd: 5, balanceUsd: (o.balance ?? 0.2) + 5, paymentId: `pay_${d.topUps}`, paidUsd: 5 };
    },
  };
  return d;
}

test("funding: enough credits -> no payment", async () => {
  const d = deps({ balance: 3 });
  assert.equal((await ensureVeniceCredits(agent, d)).status, "sufficient");
  assert.equal(d.topUps, 0);
});

test("funding: low credits -> pays $5 from its own USDC, records the expense, says so in public", async () => {
  const d = deps({ balance: 0.2, usdc: 20 });
  const r = await ensureVeniceCredits(agent, d);
  assert.equal(r.status, "topped_up");
  assert.equal(r.balanceAfter, 5.2);
  assert.equal(expenses.forAgent(agent.id).length, 1);
  assert.match(narrator.forAgent(agent.id)[0].line, /Paid \$5\.00 USDC to Venice for its own inference \(x402\)/);
  // The expense comes out of the (paper) treasury and its reserve.
  const pf = await portfolioOf({ ...agent, mode: "paper" }, async () => null);
  assert.equal(pf.usdc, 995);
  assert.equal(pf.reserveUsd, 195);
});

test("funding: not enough USDC -> doesn't wake, says it can't pay (once)", async () => {
  const d = deps({ balance: 0, usdc: 3 });
  assert.equal((await ensureVeniceCredits(agent, d)).status, "insufficient_funds");
  assert.equal((await ensureVeniceCredits(agent, d)).status, "insufficient_funds");
  assert.equal(d.topUps, 0);
  const lines = narrator.forAgent(agent.id);
  assert.equal(lines.length, 1, "no spam");
  assert.match(lines[0].line, /Can't pay for thinking/);
});

test("funding: daily cap stops runaway spend", async () => {
  const d = deps({ balance: 0, usdc: 100 });
  assert.equal((await ensureVeniceCredits(agent, d)).status, "topped_up");
  assert.equal((await ensureVeniceCredits(agent, d)).status, "topped_up");
  assert.equal((await ensureVeniceCredits(agent, d)).status, "topped_up");
  assert.equal((await ensureVeniceCredits(agent, d)).status, "daily_cap", "$15/day default");
  assert.equal(d.topUps, 3);
});

test("funding: a failed top-up is reported, not retried in a loop", async () => {
  const r = await ensureVeniceCredits(agent, deps({ balance: 0, usdc: 50, topUpFails: true }));
  assert.equal(r.status, "failed");
  assert.match(r.detail ?? "", /facilitator rejected/);
  assert.equal(expenses.forAgent(agent.id).length, 0);
});

test("Venice only when chosen and the agent has a wallet", () => {
  assert.equal(usesVenice(agent), false);
  process.env.AGENT_PROVIDER = "venice";
  assert.equal(usesVenice(agent), true);
  assert.equal(usesVenice({ ...agent, wallet: undefined }), false);
});

test("Venice model: signed request, no Venice system prompt, tools without strict, cost recorded", async () => {
  const f = fakeFetch((c) =>
    c.url.endsWith("/models")
      ? json({ data: [{ id: "deepseek-v4-flash", model_spec: { pricing: { input: { usd: 0.138 }, output: { usd: 0.275 } } } }] })
      : json({ id: "g", model: "deepseek-v4-flash", choices: [{ finish_reason: "stop", message: { role: "assistant", content: "hold" } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }),
  );
  const res = await veniceModel(signer, f)({
    max_tokens: 500,
    system: [{ type: "text", text: "SYS" }],
    messages: [{ role: "user", content: "brief" }],
    tools: [{ name: "finish_wake", description: "d", input_schema: { type: "object", properties: {} }, strict: true }],
  } as never);
  assert.equal(res.stop_reason, "end_turn");
  const chat = f.calls.find((c) => c.url.endsWith("/chat/completions"))!;
  assert.ok((chat.init?.headers as Record<string, string>)["X-Sign-In-With-X"]);
  const body = JSON.parse(String(chat.init?.body));
  assert.equal(body.venice_parameters.include_venice_system_prompt, false);
  assert.equal(body.tools[0].function.strict, undefined);
  assert.equal(body.messages[0].content, "SYS");
});

test("policy: x402 signing limited to USDC on Base, Venice payee, <= $25", () => {
  const rule = buildAgentPolicyRules().find((r) => r.method === "eth_signTypedData_v4")!;
  const by = (f: string) => rule.conditions.find((c) => c.field === f)!;
  assert.equal(by("verifyingContract").value, USDC);
  assert.equal(by("chainId").value, "8453");
  assert.equal(by("to").value, VENICE_PAY_TO);
  assert.equal(by("value").operator, "lte");
  assert.equal(by("value").value, "25000000");
  assert.equal(parseBalance({ data: { balanceUsd: "4.2" } }), 4.2);
});
