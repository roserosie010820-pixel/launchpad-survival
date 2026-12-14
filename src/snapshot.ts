// Alive-now survival snapshot (implementation ②).
//
// Why a snapshot, not a historical cohort rate: the CoinGecko Onchain API
// has no "all tokens launched in window X" denominator (megafilter ignores
// pool_created_at range params — verified 2026-12-14), and OHLCV history
// carries volume but not reserve, so day-7/30 reserve cannot be re-checked
// historically. Inventing a survival % would be fabrication. Instead this
// module measures what the API can prove today:
//   - pools meeting BOTH survival thresholds right now (reserve >= $50K
//     AND 24h volume >= $100K), grouped by launchpad;
//   - their age structure (how many have stayed alive >= 7d / >= 30d);
//   - median reserve / volume per launchpad;
//   - fresh launches (new_pools) per launchpad.
// Same query, same result: anyone can re-run it against the API.

import { H24_VOLUME_MIN_USD, RESERVE_MIN_USD, launchpadFromDex } from "./config.ts";
import { cgGet, loadEnv } from "./coingecko.ts";

export interface LaunchpadSnapshot {
  launchpad: string;
  alivePools: number;
  medianReserveUsd: number;
  medianVolume24hUsd: number;
  ageUnder7d: number;
  age7to30d: number;
  ageOver30d: number;
  longLivedSharePct: number; // % of alive pools aged >= 30d
  freshLaunches: number; // in the new_pools sample
  insight: string;
}

export interface Snapshot {
  generatedAt: string;
  sampleSize: number;
  freshSampleSize: number;
  thresholds: { reserveMinUsd: number; volume24hMinUsd: number };
  launchpads: LaunchpadSnapshot[];
  topPools: { name: string; launchpad: string; reserveUsd: number; volume24hUsd: number; ageDays: number }[];
}

interface RawPool {
  attributes?: {
    name?: string;
    pool_created_at?: string;
    reserve_in_usd?: string;
    volume_usd?: { h24?: string };
  };
  relationships?: { dex?: { data?: { id?: string } } };
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export async function buildSnapshot(pages = 5): Promise<Snapshot> {
  loadEnv();
  const now = Date.now();
  const alive: { name: string; launchpad: string; reserve: number; volume: number; ageDays: number }[] = [];
  for (let page = 1; page <= pages; page++) {
    const q = new URLSearchParams({
      networks: "solana",
      reserve_in_usd_min: String(RESERVE_MIN_USD),
      h24_volume_usd_min: String(H24_VOLUME_MIN_USD),
      checks: "good_gt_score",
      page: String(page),
    });
    const data = (await cgGet(`/onchain/pools/megafilter?${q}`)) as { data?: RawPool[] };
    for (const p of data.data ?? []) {
      const a = p.attributes ?? {};
      const dexId = p.relationships?.dex?.data?.id ?? "";
      alive.push({
        name: a.name ?? "?",
        launchpad: launchpadFromDex(dexId, a.name ?? ""),
        reserve: Number(a.reserve_in_usd ?? 0),
        volume: Number(a.volume_usd?.h24 ?? 0),
        ageDays: a.pool_created_at ? (now - Date.parse(a.pool_created_at)) / 86400000 : 0,
      });
    }
  }
  const fresh = new Map<string, number>();
  let freshSampleSize = 0;
  for (let page = 1; page <= 3; page++) {
    const data = (await cgGet(`/onchain/networks/solana/new_pools?page=${page}`)) as { data?: RawPool[] };
    for (const p of data.data ?? []) {
      freshSampleSize++;
      const lp = launchpadFromDex(p.relationships?.dex?.data?.id ?? "", p.attributes?.name ?? "");
      fresh.set(lp, (fresh.get(lp) ?? 0) + 1);
    }
  }
  const groups = new Map<string, typeof alive>();
  for (const p of alive) {
    const list = groups.get(p.launchpad) ?? [];
    list.push(p);
    groups.set(p.launchpad, list);
  }
  const launchpads: LaunchpadSnapshot[] = [...groups.entries()]
    .map(([launchpad, list]) => {
      const over30 = list.filter((p) => p.ageDays >= 30).length;
      const share = list.length ? (over30 / list.length) * 100 : 0;
      return {
        launchpad,
        alivePools: list.length,
        medianReserveUsd: median(list.map((p) => p.reserve)),
        medianVolume24hUsd: median(list.map((p) => p.volume)),
        ageUnder7d: list.filter((p) => p.ageDays < 7).length,
        age7to30d: list.filter((p) => p.ageDays >= 7 && p.ageDays < 30).length,
        ageOver30d: over30,
        longLivedSharePct: share,
        freshLaunches: fresh.get(launchpad) ?? 0,
        insight:
          `${launchpad}: ${list.length} pools alive right now (reserve ≥ $50K and 24h volume ≥ $100K); ` +
          `${over30} of them (${share.toFixed(0)}%) have stayed alive 30+ days. ` +
          `What this means: long-lived share measures staying power, not launch volume.`,
      };
    })
    .sort((a, b) => b.alivePools - a.alivePools);
  return {
    generatedAt: new Date().toISOString(),
    sampleSize: alive.length,
    freshSampleSize,
    thresholds: { reserveMinUsd: RESERVE_MIN_USD, volume24hMinUsd: H24_VOLUME_MIN_USD },
    launchpads,
    topPools: [...alive]
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 10)
      .map((p) => ({ name: p.name, launchpad: p.launchpad, reserveUsd: p.reserve, volume24hUsd: p.volume, ageDays: Math.floor(p.ageDays) })),
  };
}
