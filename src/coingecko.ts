// Minimal CoinGecko Pro API client. Node built-in fetch only — no third-party
// dependencies, so nothing needs installing.
// The API key is read ONLY from the environment (loaded from .env, never
// committed). Every call is logged to logs/ so a run can be reproduced:
// same query, same result.

import { readFileSync, existsSync } from "node:fs";
import {
  CALL_DELAY_MS,
  COINGECKO_BASE_URL,
  MEGAFILTER_CHECKS,
  H24_VOLUME_MIN_USD,
  RESERVE_MIN_USD,
} from "./config.ts";

export interface CallRecord {
  at: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  error?: string;
}

export const callLog: CallRecord[] = [];

export function loadEnv(): void {
  // Tiny .env loader: only COINGECKO_API_KEY, nothing else.
  const envPath = new URL("../.env", import.meta.url).pathname;
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*COINGECKO_API_KEY\s*=\s*(.+?)\s*$/);
    if (m && !process.env.COINGECKO_API_KEY) {
      process.env.COINGECKO_API_KEY = m[1];
    }
  }
}

export function apiKey(): string {
  const key = process.env.COINGECKO_API_KEY;
  if (!key || key === "<redacted>" || key.trim() === "") {
    throw new Error(
      "COINGECKO_API_KEY is not set. Copy .env.example to .env and put the " +
        "shared Analyst key in it (key only in .env, never in the repo, " +
        "never in chat). Endpoint chain stopped before any API call.",
    );
  }
  return key;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function cgGet(path: string): Promise<unknown> {
  const key = apiKey();
  const url = `${COINGECKO_BASE_URL}${path}`;
  const started = Date.now();
  const res = await fetch(url, {
    headers: { "x-cg-pro-api-key": key, accept: "application/json" },
  });
  const ms = Date.now() - started;
  const record: CallRecord = {
    at: new Date().toISOString(),
    method: "GET",
    path,
    status: res.status,
    ms,
  };
  callLog.push(record);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    record.error = body.slice(0, 500);
    throw new Error(`CoinGecko ${res.status} on ${path}: ${body.slice(0, 300)}`);
  }
  await sleep(CALL_DELAY_MS);
  return res.json() as Promise<unknown>;
}

/**
 * Step 1 of the endpoint chain: new pools on Solana, filtered by the
 * survival thresholds, newest first (sorted client-side by pool_created_at,
 * so the chain does not depend on an undocumented server sort).
 */
export async function megafilterNewPools(page = 1): Promise<unknown> {
  const q = new URLSearchParams({
    networks: "solana",
    reserve_in_usd_min: String(RESERVE_MIN_USD),
    h24_volume_usd_min: String(H24_VOLUME_MIN_USD),
    checks: MEGAFILTER_CHECKS,
    page: String(page),
  });
  return cgGet(`/onchain/pools/megafilter?${q.toString()}`);
}

/** Step 2: daily OHLCV for one pool (reserve + volume history). */
export async function poolOhlcv(poolAddress: string, days = 30): Promise<unknown> {
  return cgGet(
    `/onchain/networks/solana/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=${days}`,
  );
}

/** Step 3: all pools for one token (first-appearance time + attribution). */
export async function tokenPools(tokenAddress: string): Promise<unknown> {
  return cgGet(`/onchain/networks/solana/tokens/${tokenAddress}/pools`);
}

/** Step 4: token info (mint/freeze authority as auxiliary flags). */
export async function tokenInfo(tokenAddress: string): Promise<unknown> {
  return cgGet(`/onchain/networks/solana/tokens/${tokenAddress}/info`);
}

/** Step 5 (reference only): top holders, for concentration context. */
export async function tokenTopHolders(tokenAddress: string): Promise<unknown> {
  return cgGet(`/onchain/networks/solana/tokens/${tokenAddress}/top_holders`);
}
