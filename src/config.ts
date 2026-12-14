// Shared constants for the Launchpad Survival study.
// Survival definition and validation method are frozen by the judgment
// (Superteam-Coingecko-Analytics-判断结论.md §2). Do not change the
// thresholds without a new judgment round.

/** CoinGecko Pro API base URL (Analyst plan). */
export const COINGECKO_BASE_URL = "https://pro-api.coingecko.com/api/v3";

/** Solana network id in CoinGecko Onchain API. */
export const NETWORK = "solana";

/** Survival threshold 1: pool reserve must be >= $50,000. */
export const RESERVE_MIN_USD = 50_000;

/** Survival threshold 2: 24h trading volume must be >= $100,000. */
export const H24_VOLUME_MIN_USD = 100_000;

/** Survival checkpoints, in days after a token's first pool appears. */
export const SURVIVAL_DAYS = [7, 30] as const;

/** Launchpads with fewer than this many tokens are flagged "small sample". */
export const SMALL_SAMPLE_MAX = 20;

/** Dashboard data cache, in milliseconds (15 minutes, per judgment §3). */
export const CACHE_TTL_MS = 15 * 60 * 1000;

/** Static server port (local dev). */
export const SERVE_PORT = 5173;

/** Analyst plan rate limit (500 RPM). We stay far below it: one call per
 *  step plus a small delay, and the dashboard caches for 15 minutes. */
export const CALL_DELAY_MS = 500;

/** Megafilter check that works on Solana. `no_honeypot` does NOT support
 *  Solana (Kit note); use `good_gt_score` instead. */
export const MEGAFILTER_CHECKS = "good_gt_score";

/**
 * Launchpad attribution rule (v1, frozen wording; refine only with real
 * data in implementation ②): a token belongs to the launchpad of the pool
 * where it FIRST appeared. Attribution is derived from the pool's dex id
 * and pool name; if neither maps to a known launchpad, the token is
 * labelled "unknown" — never force-assigned.
 */
export const LAUNCHPAD_BY_DEX_ID: Record<string, string> = {
  "pump-fun-amm": "pump.fun",
  "pumpswap": "pump.fun",
  "pump-fun": "pump.fun",
  "raydium-launchlab": "Raydium LaunchLab",
  "raydium": "Raydium",
  "raydium-clmm": "Raydium",
  "meteora": "Meteora",
  "meteora-dlmm": "Meteora",
  "meteora-damm-v2": "Meteora",
  "orca": "Orca",
};

export function launchpadFromDex(dexId: string, poolName: string): string {
  const byDex = LAUNCHPAD_BY_DEX_ID[dexId.toLowerCase()];
  if (byDex) return byDex;
  const name = poolName.toLowerCase();
  if (name.includes("pump")) return "pump.fun";
  if (name.includes("launchlab")) return "Raydium LaunchLab";
  if (name.includes("meteora")) return "Meteora";
  return "unknown";
}
