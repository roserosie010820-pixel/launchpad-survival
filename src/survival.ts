// Survival-rate algorithm (judgment §2, frozen).
// A token SURVIVES at day N (N = 7 or 30 after its first pool appears) iff
// BOTH hold at that checkpoint:
//   1. pool reserve >= $50,000
//   2. 24h trading volume >= $100,000
// Missing either condition = not survived. The definition is mechanical:
// same query, same result, anyone can re-check it.
// Survival rates are computed by THIS project, not a CoinGecko field.

import {
  H24_VOLUME_MIN_USD,
  RESERVE_MIN_USD,
  SMALL_SAMPLE_MAX,
  SURVIVAL_DAYS,
  launchpadFromDex,
} from "./config.ts";

export interface PoolSnapshot {
  tokenAddress: string;
  poolAddress: string;
  poolName: string;
  dexId: string;
  poolCreatedAt: string; // ISO timestamp of first appearance
  reserveUsd: number;
  h24VolumeUsd: number;
}

export interface TokenCohort {
  tokenAddress: string;
  launchpad: string;
  firstSeenAt: string;
  /** checkpoint day -> survived? (only present once the day has passed) */
  checkpoints: Partial<Record<7 | 30, boolean>>;
}

export function isSurvived(reserveUsd: number, h24VolumeUsd: number): boolean {
  return reserveUsd >= RESERVE_MIN_USD && h24VolumeUsd >= H24_VOLUME_MIN_USD;
}

export function launchpadOf(pool: PoolSnapshot): string {
  return launchpadFromDex(pool.dexId, pool.poolName);
}

/** Group tokens by launchpad and compute survival rates per checkpoint. */
export interface LaunchpadStats {
  launchpad: string;
  total: number;
  smallSample: boolean;
  byDay: Record<string, { eligible: number; survived: number; rate: number | null }>;
  /** One plain-language sentence: what this block means (judgment §2). */
  insight: string;
}

export function summarizeByLaunchpad(tokens: TokenCohort[]): LaunchpadStats[] {
  const groups = new Map<string, TokenCohort[]>();
  for (const t of tokens) {
    const list = groups.get(t.launchpad) ?? [];
    list.push(t);
    groups.set(t.launchpad, list);
  }
  const out: LaunchpadStats[] = [];
  for (const [launchpad, list] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const byDay: LaunchpadStats["byDay"] = {};
    for (const day of SURVIVAL_DAYS) {
      const eligible = list.filter((t) => t.checkpoints[day] !== undefined);
      const survived = eligible.filter((t) => t.checkpoints[day] === true).length;
      byDay[String(day)] = {
        eligible: eligible.length,
        survived,
        rate: eligible.length > 0 ? survived / eligible.length : null,
      };
    }
    const d7 = byDay["7"];
    const d30 = byDay["30"];
    const fmt = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(1)}%`);
    const insight =
      `In this cohort, ${launchpad} launched ${list.length} tokens; ` +
      `7-day survival ${fmt(d7.rate)} (${d7.survived}/${d7.eligible} eligible), ` +
      `30-day survival ${fmt(d30.rate)} (${d30.survived}/${d30.eligible} eligible). ` +
      `What this means: ${list.length < SMALL_SAMPLE_MAX ? "sample is small, treat as indicative only — " : ""}` +
      `survival here measures real liquidity (reserve + volume), not how many tokens were issued.`;
    out.push({
      launchpad,
      total: list.length,
      smallSample: list.length < SMALL_SAMPLE_MAX,
      byDay,
      insight,
    });
  }
  return out;
}

/**
 * Weekly spot check (judgment §2 validation rule ②): pick 5 tokens at
 * random, re-check their survival call against the API by hand, and record
 * the result. This function only selects the sample; the check itself is
 * recorded in the weekly report.
 */
export function pickSpotCheckSample(tokens: TokenCohort[], n = 5): TokenCohort[] {
  const shuffled = [...tokens].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(n, shuffled.length));
}
