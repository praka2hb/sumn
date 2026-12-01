import assert from "node:assert/strict";
import { test } from "node:test";

import { volumeSplit, type VolumeSplit } from "@bankr/launch-sdk";

import { agentLaunchInput, checkSplit, padRegistration, padTerms, platformShareWad } from "../src/coin/bankr.js";
import { BANKR_COIN } from "../src/config/addresses.js";

const agent = "0x000000000000000000000000000000000000a9e7" as const;
const platform = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as const;
const base = { name: "Earnings Sniper", symbol: "SNIPE", metadataUri: "", agentWallet: agent, launcher: platform, launchpadId: 8n };

test("BANKR_COIN shares add up to the fee", () => {
  assert.equal(BANKR_COIN.bankrPips + BANKR_COIN.platformPips + BANKR_COIN.agentPips, BANKR_COIN.feePips);
});

test("the SDK's own split math pays the agent 1.0% and the platform 0.35% on our pad terms", () => {
  const s = volumeSplit({
    steadyPips: BANKR_COIN.feePips,
    terms: { payees: [platform], steadySharesWad: [platformShareWad()] },
    economics: { referrerBps: 0, holdersBps: 0, autoLpBps: 0, buybackBps: 0 },
    bankrTerms: { bankrFeeBps: 1000, bankrMinPips: 250, holdersShareBps: 5000 },
  });
  assert.ok(Math.abs(s.creatorPips - 10_000) <= 1, `agent ${s.creatorPips}`);
  assert.ok(Math.abs(s.payees[0].pips - 3_500) <= 1, `platform ${s.payees[0].pips}`);
  assert.equal(s.bankrPips + s.holdersBnkrPips, 1_500);
  assert.doesNotThrow(() => checkSplit(s, agent, platform));
});

test("checkSplit refuses a launch that pays the agent less", () => {
  const good: VolumeSplit = {
    feePips: 15_000, bankrPips: 750, holdersBnkrPips: 750, referrerPips: 0,
    payees: [{ address: platform, pips: 3_500 }], creatorHoldersPips: 0, autoLpPips: 0, buybackPips: 0, creatorPips: 10_000,
  };
  assert.doesNotThrow(() => checkSplit(good, agent, platform));
  assert.throws(() => checkSplit({ ...good, creatorPips: 7_000, autoLpPips: 3_000 }, agent, platform), /agent/);
  assert.throws(() => checkSplit({ ...good, payees: [{ address: agent, pips: 3_500 }] }, agent, platform), /platform/);
  assert.throws(() => checkSplit({ ...good, payees: [...good.payees, { address: agent, pips: 0 }] }, agent, platform), /payees/);
  assert.throws(() => checkSplit({ ...good, feePips: 10_000 }, agent, platform), /total fee/);
});

test("agent launch input: USDC pair, flat 1.5%, no vesting, agent is the only fee recipient", () => {
  const i = agentLaunchInput({ ...base, startFdvUsd: 10_000 });
  assert.equal(i.quote, "USDC");
  assert.equal(i.startFdv, 10_000n * 10n ** 6n);
  assert.deepEqual(i.schedule, { startPips: 15_000, steadyPips: 15_000, decaySecs: 0 });
  assert.equal(i.feeRecipient, agent);
  assert.deepEqual(i.vesting, { bps: 0 });
  assert.equal(i.autoLpBps, 0);
  assert.equal(i.holderShareBps, 0);
  assert.equal(i.devBuy, undefined);
  assert.equal(agentLaunchInput({ ...base, devBuyUsdc: 5 }).devBuy?.amount, 5_000_000n);
});

test("agent launch input refuses bad values and Bankr's own pad", () => {
  assert.throws(() => agentLaunchInput({ ...base, startFdvUsd: 1_000 }), /startFdvUsd/);
  assert.throws(() => agentLaunchInput({ ...base, symbol: "snipe" }), /symbol/);
  assert.throws(() => agentLaunchInput({ ...base, launchpadId: 0n }), /Bankr's own/);
});

test("launchpad registration and terms", () => {
  const r = padRegistration(platform, platform);
  assert.equal(r.payees.length, 1);
  assert.equal(r.payees[0].shareWad, platformShareWad());
  const k = padTerms().knobs!;
  assert.deepEqual(k.steadyPips, { min: 15_000, max: 15_000, default: 15_000 });
  assert.deepEqual(k.vestBps, { min: 0, max: 0, default: 0 });
});
