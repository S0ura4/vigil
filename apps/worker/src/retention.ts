import { sql } from "drizzle-orm";
import type { Db } from "@vigil/db";
import { config, log } from "./config";

/*
 * Keeps the database small without losing history:
 *   1. Roll raw checks of the last 3 UTC days up into check_daily (one row per site per day).
 *      Re-running is safe: a day's row is only replaced by a summary built from at least as many checks,
 *      so once raw rows start being deleted the finished summary is never overwritten by a partial one.
 *   2. Only if that succeeded: delete raw checks older than RAW_RETENTION_HOURS (48h).
 *   3. Drop daily rollups and closed incidents older than HISTORY_RETENTION_DAYS (90),
 *      alert log rows older than LOG_RETENTION_DAYS (90), and test-send requests and server checkups older than 30 days.
 */
export async function rollupAndPrune(db: Db) {
  const t0 = Date.now();
  await db.execute(sql`
    WITH raw AS (
      SELECT monitor_id, (checked_at AT TIME ZONE 'UTC')::date AS day, ok, category, status_code, latency_ms, error, checked_at
      FROM checks
      WHERE checked_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '2 days') AT TIME ZONE 'UTC'
    ),
    base AS (
      SELECT monitor_id, day, count(*)::int AS total, (count(*) FILTER (WHERE ok))::int AS oks,
             (count(*) FILTER (WHERE category = 'slow'))::int AS slow,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::int AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)::int AS p95,
             avg(latency_ms)::int AS avg_ms, max(latency_ms)::int AS max_ms,
             min(checked_at) AS first_at, max(checked_at) AS last_at
      FROM raw GROUP BY 1, 2
    ),
    codes AS (
      SELECT monitor_id, day, jsonb_object_agg(k, n) AS codes
      FROM (SELECT monitor_id, day, coalesce(status_code::text, category::text) AS k, count(*)::int AS n FROM raw GROUP BY 1, 2, 3) x
      GROUP BY 1, 2
    ),
    cats AS (
      SELECT monitor_id, day, jsonb_object_agg(category, n) AS categories
      FROM (SELECT monitor_id, day, category, count(*)::int AS n FROM raw GROUP BY 1, 2, 3) x
      GROUP BY 1, 2
    ),
    errs AS (
      SELECT monitor_id, day, jsonb_agg(jsonb_build_object('error', error, 'n', n, 'last', last) ORDER BY n DESC) AS errors
      FROM (
        SELECT monitor_id, day, error, count(*)::int AS n, max(checked_at) AS last,
               row_number() OVER (PARTITION BY monitor_id, day ORDER BY count(*) DESC) AS rn
        FROM raw WHERE NOT ok AND error IS NOT NULL GROUP BY 1, 2, 3
      ) e WHERE rn <= 5 GROUP BY 1, 2
    )
    INSERT INTO check_daily (monitor_id, day, total, oks, slow, p50_ms, p95_ms, avg_ms, max_ms, codes, categories, errors, first_at, last_at)
    SELECT b.monitor_id, b.day, b.total, b.oks, b.slow, b.p50, b.p95, b.avg_ms, b.max_ms, c.codes, k.categories, coalesce(e.errors, '[]'::jsonb), b.first_at, b.last_at
    FROM base b
    JOIN codes c USING (monitor_id, day)
    JOIN cats k USING (monitor_id, day)
    LEFT JOIN errs e USING (monitor_id, day)
    ON CONFLICT (monitor_id, day) DO UPDATE SET
      total = EXCLUDED.total, oks = EXCLUDED.oks, slow = EXCLUDED.slow, p50_ms = EXCLUDED.p50_ms, p95_ms = EXCLUDED.p95_ms,
      avg_ms = EXCLUDED.avg_ms, max_ms = EXCLUDED.max_ms, codes = EXCLUDED.codes, categories = EXCLUDED.categories,
      errors = EXCLUDED.errors, first_at = EXCLUDED.first_at, last_at = EXCLUDED.last_at
    WHERE EXCLUDED.total >= check_daily.total
  `);

  const del = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { count: number }).count ?? 0;
  const raw = await del(sql`DELETE FROM checks WHERE checked_at < now() - make_interval(hours => ${config.rawRetentionHours})`);
  const days = await del(sql`DELETE FROM check_daily WHERE day < (now() AT TIME ZONE 'UTC')::date - ${config.historyDays}::int`);
  const incs = await del(sql`DELETE FROM incidents WHERE ended_at IS NOT NULL AND ended_at < now() - make_interval(days => ${config.historyDays})`);
  const logs = await del(sql`DELETE FROM alert_log WHERE at < now() - make_interval(days => ${config.logDays})`);
  const tests = await del(sql`DELETE FROM email_tests WHERE created_at < now() - interval '30 days'`);
  await del(sql`DELETE FROM agent_reports WHERE kind <> 'auto' AND at < now() - interval '30 days'`);
  log("retention", `rolled up 3 days; deleted ${raw} raw checks, ${days} old daily rows, ${incs} incidents, ${logs} log rows, ${tests} test sends`, { ms: Date.now() - t0 });
}
