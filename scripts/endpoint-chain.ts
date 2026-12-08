// Endpoint chain runner — implementation ①, step 1 (judgment §8 item 1).
// Product's own chain: megafilter (by pool creation time) → OHLCV → pools
// → token info. NOT the recipe's RWA chain (judgment correction).
// Stops at the first failure and writes the full log to logs/, so the
// handover can show exactly what ran and what failed. No fake data.

import { writeFileSync, mkdirSync } from "node:fs";
import {
  callLog,
  loadEnv,
  megafilterNewPools,
  poolOhlcv,
  tokenInfo,
  tokenPools,
  tokenTopHolders,
} from "../src/coingecko.ts";

const LOG_DIR = new URL("../logs/", import.meta.url).pathname;

async function main(): Promise<void> {
  loadEnv();
  mkdirSync(LOG_DIR, { recursive: true });
  const startedAt = new Date().toISOString();
  const steps: Array<{ step: string; ok: boolean; detail: string }> = [];
  let firstPoolAddress = "";
  let firstTokenAddress = "";
  try {
    // Step 1: megafilter, newest pools first.
    const mf = (await megafilterNewPools(1)) as {
      data?: Array<{ id?: string; attributes?: { address?: string; pool_created_at?: string; name?: string } }>;
    };
    const pools = mf.data ?? [];
    pools.sort((a, b) =>
      String(b.attributes?.pool_created_at ?? "").localeCompare(
        String(a.attributes?.pool_created_at ?? ""),
      ),
    );
    firstPoolAddress = pools[0]?.attributes?.address ?? "";
    steps.push({
      step: "1 megafilter (solana, reserve>=50k, h24>=100k, good_gt_score)",
      ok: true,
      detail: `${pools.length} pools on page 1; newest: ${pools[0]?.attributes?.name ?? "?"} created ${pools[0]?.attributes?.pool_created_at ?? "?"}`,
    });
    if (!firstPoolAddress) throw new Error("megafilter returned no pools; cannot continue the chain.");

    // Step 2: OHLCV for the newest pool.
    const ohlcv = (await poolOhlcv(firstPoolAddress, 7)) as { data?: { attributes?: { ohlcv_list?: unknown[] } } };
    const bars = ohlcv.data?.attributes?.ohlcv_list ?? [];
    steps.push({
      step: "2 OHLCV (newest pool, 7 daily bars)",
      ok: true,
      detail: `${bars.length} bars returned for pool ${firstPoolAddress}`,
    });

    // Step 3: pools for the token of that pool — token address comes from
    // the pool's base token; use the pool's token info via the pools call
    // needs a token address, so read it from the megafilter payload first.
    // The megafilter payload carries relationships.base_token; fall back to
    // the first pool's token from the OHLCV step if absent.
    const baseToken = (mf.data?.[0] as unknown as {
      relationships?: { base_token?: { data?: { id?: string } } };
    })?.relationships?.base_token?.data?.id;
    // CoinGecko onchain pool ids are "network_address"; the token id is
    // "network_address" too — take the address part after the underscore.
    firstTokenAddress = (baseToken ?? "").includes("_")
      ? (baseToken as string).split("_").slice(1).join("_")
      : (baseToken ?? "");
    if (!firstTokenAddress) {
      throw new Error("could not read base token address from megafilter payload; chain stops here (no invented address).");
    }
    const poolsRes = (await tokenPools(firstTokenAddress)) as { data?: unknown[] };
    steps.push({
      step: "3 token pools",
      ok: true,
      detail: `${(poolsRes.data ?? []).length} pools for token ${firstTokenAddress}`,
    });

    // Step 4: token info.
    const info = (await tokenInfo(firstTokenAddress)) as {
      data?: { attributes?: { name?: string; mint_authority?: string | null; freeze_authority?: string | null } };
    };
    const attrs = info.data?.attributes ?? {};
    steps.push({
      step: "4 token info",
      ok: true,
      detail: `name=${attrs.name ?? "?"} mint_authority=${attrs.mint_authority ?? "null"} freeze_authority=${attrs.freeze_authority ?? "null"}`,
    });

    // Step 5 (reference): top holders.
    const holders = (await tokenTopHolders(firstTokenAddress)) as { data?: unknown[] };
    steps.push({
      step: "5 top holders (reference)",
      ok: true,
      detail: `${(holders.data ?? []).length} holders returned`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    steps.push({ step: "FAILED", ok: false, detail: msg });
    const log = { startedAt, finishedAt: new Date().toISOString(), ok: false, steps, calls: callLog };
    const path = `${LOG_DIR}endpoint-chain-${startedAt.slice(0, 19).replace(/[:T]/g, "-")}.json`;
    writeFileSync(path, JSON.stringify(log, null, 2), "utf8");
    console.error(`ENDPOINT CHAIN FAILED: ${msg}`);
    console.error(`Full log: ${path}`);
    process.exit(1);
  }
  const log = { startedAt, finishedAt: new Date().toISOString(), ok: true, steps, calls: callLog };
  const path = `${LOG_DIR}endpoint-chain-${startedAt.slice(0, 19).replace(/[:T]/g, "-")}.json`;
  writeFileSync(path, JSON.stringify(log, null, 2), "utf8");
  console.log("ENDPOINT CHAIN OK — all 5 steps ran against live CoinGecko data.");
  for (const s of steps) console.log(`  ${s.step} — ${s.detail}`);
  console.log(`Full log: ${path}`);
}

main();
