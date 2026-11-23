import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Tiny local state for the money-loop test (gitignored). The real app keeps this in the database. */
const DIR = join(process.cwd(), ".state");
const FILE = join(DIR, "money-loop.json");

export type LoopState = {
  agentId?: string;
  walletId?: string;
  agentAddress?: `0x${string}`;
  policyId?: string;
  poolId?: `0x${string}`;
  coin?: `0x${string}`;
  vault?: `0x${string}`;
  launchTx?: `0x${string}`;
  [k: string]: unknown;
};

export function load(): LoopState {
  return existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as LoopState) : {};
}

export function save(patch: LoopState): LoopState {
  mkdirSync(DIR, { recursive: true });
  const next = { ...load(), ...patch };
  writeFileSync(FILE, JSON.stringify(next, null, 2));
  return next;
}

export const SEND = process.argv.includes("--send");

export function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

export function banner(title: string) {
  console.log(`\n== ${title} ${SEND ? "(SENDING ON BASE MAINNET)" : "(simulation only; add --send to broadcast)"} ==`);
}

export function need<T>(v: T | undefined, what: string): T {
  if (v === undefined || v === null || v === "") throw new Error(`missing ${what}; run the earlier step first`);
  return v;
}
