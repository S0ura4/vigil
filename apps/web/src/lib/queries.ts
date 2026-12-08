import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { checks, incidents, monitors, monitorState, providers, providerStatus, recipients, users } from "@vigil/db";
import type { AuthUser } from "./auth";
import { monitorScope } from "./access";
import { db } from "./db";

export const BUCKETS = 90;          // 90 segments over 24h
export const BUCKET_SEC = 960;      // 16 minutes each

export type Bucket = { total: number; oks: number; lat: number | null };

export type MonitorRow = Awaited<ReturnType<typeof listMonitors>>[number];

export async function listMonitors(u: Pick<AuthUser, "id" | "role">) {
  const rows = await db()
    .select({
      m: monitors, s: monitorState, ownerName: users.username,
      coOwners: sql<string[] | null>`(SELECT array_agg(cu.username ORDER BY cu.username) FROM monitor_shares cs JOIN users cu ON cu.id = cs.user_id WHERE cs.monitor_id = ${monitors.id} AND cs.co_owner)`,
      iCoOwn: sql<boolean>`EXISTS (SELECT 1 FROM monitor_shares cs WHERE cs.monitor_id = ${monitors.id} AND cs.user_id = ${u.id} AND cs.co_owner)`,
      sharedWithMe: sql<boolean>`EXISTS (SELECT 1 FROM monitor_shares cs WHERE cs.monitor_id = ${monitors.id} AND cs.user_id = ${u.id})`,
    })
    .from(monitors)
    .leftJoin(monitorState, eq(monitorState.monitorId, monitors.id))
    .leftJoin(users, eq(users.id, monitors.ownerId))
    .where(monitorScope(u))
    .orderBy(monitors.name);
  const ids = rows.map((r) => r.m.id);
  if (!ids.length) return [];

  const agg = (await db().execute(sql`
    SELECT monitor_id,
           floor(extract(epoch FROM (now() - checked_at)) / ${BUCKET_SEC})::int AS b,
           count(*)::int AS total,
           (count(*) FILTER (WHERE ok))::int AS oks,
           avg(latency_ms)::int AS lat
    FROM checks
    WHERE checked_at > now() - interval '24 hours' AND monitor_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
    GROUP BY 1, 2
  `)) as unknown as Array<{ monitor_id: string; b: number; total: number; oks: number; lat: number | null }>;

  const byMonitor = new Map<string, Bucket[]>();
  for (const r of agg) {
    if (r.b < 0 || r.b >= BUCKETS) continue;
    let arr = byMonitor.get(r.monitor_id);
    if (!arr) {
      arr = Array.from({ length: BUCKETS }, () => ({ total: 0, oks: 0, lat: null }));
      byMonitor.set(r.monitor_id, arr);
    }
    arr[BUCKETS - 1 - r.b] = { total: r.total, oks: r.oks, lat: r.lat }; // left = oldest
  }

  return rows.map(({ m, s, ownerName, coOwners, iCoOwn, sharedWithMe }) => {
    const buckets = byMonitor.get(m.id) ?? Array.from({ length: BUCKETS }, () => ({ total: 0, oks: 0, lat: null }));
    const total = buckets.reduce((a, b) => a + b.total, 0);
    const oks = buckets.reduce((a, b) => a + b.oks, 0);
    return { ...m, state: s, buckets, uptime24h: total ? (oks / total) * 100 : null, ownerName, coOwners: coOwners ?? [], mine: m.ownerId === u.id || iCoOwn, sharedWithMe };
  });
}

export async function upstream() {
  return db()
    .select({ p: providers, s: providerStatus })
    .from(providers)
    .leftJoin(providerStatus, eq(providerStatus.providerId, providers.id))
    .orderBy(providers.name);
}

export async function openIncidents(u: Pick<AuthUser, "id" | "role">) {
  return db()
    .select({ i: incidents, name: monitors.name, url: monitors.url })
    .from(incidents)
    .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
    .where(and(sql`${incidents.endedAt} IS NULL`, monitorScope(u)))
    .orderBy(desc(incidents.startedAt));
}

export async function monitorDetail(id: string) {
  const [row] = await db()
    .select({ m: monitors, s: monitorState })
    .from(monitors)
    .leftJoin(monitorState, eq(monitorState.monitorId, monitors.id))
    .where(eq(monitors.id, id));
  if (!row) return null;

  const series = (await db().execute(sql`
    SELECT date_trunc('minute', checked_at) - (extract(minute FROM checked_at)::int % 10) * interval '1 minute' AS t,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::int AS p50,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)::int AS p95,
           count(*)::int AS total,
           (count(*) FILTER (WHERE ok))::int AS oks
    FROM checks
    WHERE monitor_id = ${id} AND checked_at > now() - interval '24 hours'
    GROUP BY 1 ORDER BY 1
  `)) as unknown as Array<{ t: string; p50: number; p95: number; total: number; oks: number }>;

  // 24h from raw checks; longer windows from the daily rollups (raw is only kept ~48h).
  const uptime = (await db().execute(sql`
    SELECT
      (SELECT (100.0 * count(*) FILTER (WHERE ok) / NULLIF(count(*), 0))::float FROM checks WHERE monitor_id = ${id} AND checked_at > now() - interval '24 hours') AS d1,
      (SELECT (100.0 * sum(oks) / NULLIF(sum(total), 0))::float FROM check_daily WHERE monitor_id = ${id} AND day > (now() AT TIME ZONE 'UTC')::date - 7) AS d7,
      (SELECT (100.0 * sum(oks) / NULLIF(sum(total), 0))::float FROM check_daily WHERE monitor_id = ${id} AND day > (now() AT TIME ZONE 'UTC')::date - 30) AS d30,
      (SELECT (100.0 * sum(oks) / NULLIF(sum(total), 0))::float FROM check_daily WHERE monitor_id = ${id} AND day > (now() AT TIME ZONE 'UTC')::date - 90) AS d90
  `)) as unknown as Array<{ d1: number | null; d7: number | null; d30: number | null; d90: number | null }>;

  // Hour-by-hour for the last 24h (0 = the current hour).
  const hours = (await db().execute(sql`
    SELECT floor(extract(epoch FROM (now() - checked_at)) / 3600)::int AS h, count(*)::int AS total,
           (count(*) FILTER (WHERE ok))::int AS oks, (count(*) FILTER (WHERE category = 'slow'))::int AS slow,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::int AS p50,
           (array_agg(coalesce(status_code::text, category::text) ORDER BY checked_at DESC) FILTER (WHERE NOT ok))[1] AS fail
    FROM checks WHERE monitor_id = ${id} AND checked_at > now() - interval '24 hours'
    GROUP BY 1
  `)) as unknown as Array<{ h: number; total: number; oks: number; slow: number; p50: number; fail: string | null }>;

  // Consecutive identical results collapsed into runs ("gaps and islands"): 2,800 rows -> a handful of lines.
  const runs = (await db().execute(sql`
    WITH c AS (
      SELECT checked_at, ok, category, status_code, latency_ms, error,
             CASE WHEN ok THEN 'ok' ELSE category::text || ':' || coalesce(status_code::text, '') END AS k
      FROM checks WHERE monitor_id = ${id} AND checked_at > now() - interval '24 hours'
    ), g AS (
      SELECT *, row_number() OVER (ORDER BY checked_at) - row_number() OVER (PARTITION BY k ORDER BY checked_at) AS grp FROM c
    )
    SELECT bool_and(ok) AS ok, (array_agg(category ORDER BY checked_at DESC))[1] AS category,
           (array_agg(status_code ORDER BY checked_at DESC))[1] AS status_code,
           min(checked_at) AS from_at, max(checked_at) AS to_at, count(*)::int AS n,
           avg(latency_ms)::int AS avg_ms, max(latency_ms)::int AS max_ms, (count(*) FILTER (WHERE category = 'slow'))::int AS slow,
           (array_agg(error ORDER BY checked_at DESC) FILTER (WHERE error IS NOT NULL))[1] AS error
    FROM g GROUP BY k, grp ORDER BY max(checked_at) DESC LIMIT 30
  `)) as unknown as Array<{ ok: boolean; category: string; status_code: number | null; from_at: string; to_at: string; n: number; avg_ms: number; max_ms: number; slow: number; error: string | null }>;

  const days = (await db().execute(sql`
    SELECT day::text AS day, total, oks, p50_ms, errors FROM check_daily
    WHERE monitor_id = ${id} AND day > (now() AT TIME ZONE 'UTC')::date - 90 ORDER BY day
  `)) as unknown as Array<{ day: string; total: number; oks: number; p50_ms: number | null; errors: Array<{ error: string; n: number }> }>;

  const codes = (await db().execute(sql`
    SELECT coalesce(status_code::text, category::text) AS code, count(*)::int AS n
    FROM checks WHERE monitor_id = ${id} AND checked_at > now() - interval '24 hours'
    GROUP BY 1 ORDER BY 2 DESC LIMIT 8
  `)) as unknown as Array<{ code: string; n: number }>;

  const incs = await db().select().from(incidents).where(eq(incidents.monitorId, id)).orderBy(desc(incidents.startedAt)).limit(20);

  return { ...row.m, state: row.s, series, uptime: uptime[0] ?? { d1: null, d7: null, d30: null, d90: null }, codes, hours, runs, days, incidents: incs };
}

/** Your own alert recipients (alerts for your sites go to this list). */
export async function listRecipients(u: Pick<AuthUser, "id">) {
  return db().select().from(recipients).where(eq(recipients.ownerId, u.id)).orderBy(recipients.name);
}
