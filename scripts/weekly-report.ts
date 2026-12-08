// Weekly report runner: generates reports/weekly-YYYY-MM-DD.md from live
// CoinGecko data. Data window defaults to the last 7 days.

import { generateWeeklyReport } from "../src/report.ts";

const end = new Date();
const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
const windowStart = start.toISOString().slice(0, 10);
const windowEnd = end.toISOString().slice(0, 10);

generateWeeklyReport({ windowStart, windowEnd })
  .then((path) => console.log(`Weekly report written: ${path}`))
  .catch((err: unknown) => {
    console.error(`WEEKLY REPORT FAILED: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
