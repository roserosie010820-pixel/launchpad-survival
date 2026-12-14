// Static dashboard server. No backend, no database: the dashboard is a
// static page; data is fetched client-side from the CoinGecko API through
// the /api proxy below, cached server-side for 15 minutes (judgment §3).
// The API key never reaches the browser: the proxy adds the key header
// server-side. Without a key in .env the API routes answer 503 with a
// plain-language message and the page shows its "no data yet" state.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { CACHE_TTL_MS, SERVE_PORT } from "./config.ts";
import { apiKey, cgGet, loadEnv } from "./coingecko.ts";
import { buildSnapshot } from "./snapshot.ts";

const PUBLIC_DIR = new URL("../public/", import.meta.url).pathname;
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

interface CacheEntry {
  at: number;
  body: string;
}
const cache = new Map<string, CacheEntry>();

async function cachedCg(path: string): Promise<{ status: number; body: string }> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { status: 200, body: hit.body };
  }
  const data = await cgGet(path);
  const body = JSON.stringify(data);
  cache.set(path, { at: Date.now(), body });
  return { status: 200, body };
}

function send(res: ServerResponse, status: number, body: string, type: string): void {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname === "/api/health") {
      loadEnv();
      let keyState = "missing";
      try {
        apiKey();
        keyState = "set";
      } catch {
        keyState = "missing";
      }
      send(res, 200, JSON.stringify({ ok: true, key: keyState, cacheTtlMs: CACHE_TTL_MS }), MIME[".json"]);
      return;
    }
    if (url.pathname === "/api/megafilter") {
      loadEnv();
      const q = new URLSearchParams({
        networks: "solana",
        reserve_in_usd_min: "50000",
        h24_volume_usd_min: "100000",
        checks: "good_gt_score",
        page: url.searchParams.get("page") ?? "1",
      });
      const r = await cachedCg(`/onchain/pools/megafilter?${q.toString()}`);
      send(res, r.status, r.body, MIME[".json"]);
      return;
    }
    if (url.pathname === "/api/survival") {
      const hit = cache.get("survival");
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) { send(res, 200, hit.body, MIME[".json"]); return; }
      const body = JSON.stringify(await buildSnapshot());
      cache.set("survival", { at: Date.now(), body });
      send(res, 200, body, MIME[".json"]);
      return;
    }
    // Static files.
    const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\//, "");
    const file = join(PUBLIC_DIR, rel);
    if (!existsSync(file) || !file.startsWith(PUBLIC_DIR)) {
      send(res, 404, "not found", "text/plain");
      return;
    }
    send(res, 200, readFileSync(file, "utf8"), MIME[extname(file)] ?? "application/octet-stream");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes("COINGECKO_API_KEY is not set") ? 503 : 500;
    send(res, status, JSON.stringify({ error: msg }), MIME[".json"]);
  }
});

server.listen(SERVE_PORT, () => {
  console.log(`Launchpad Survival dashboard: http://localhost:${SERVE_PORT}/`);
  console.log(`Cache: ${CACHE_TTL_MS / 60000} minutes. Last update shown on the page.`);
});
