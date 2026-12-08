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
    .select({ m: monitors, s: monitorState, ownerName: users.username })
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

  return rows.map(({ m, s, ownerName }) => {
    const buckets = byMonitor.get(m.id) ?? Array.from({ length: BUCKETS }, () => ({ total: 0, oks: 0, lat: null }));
    const total = buckets.reduce((a, b) => a + b.total, 0);
    const oks = buckets.reduce((a, b) => a + b.oks, 0);
    return { ...m, state: s, buckets, uptime24h: total ? (oks / total) * 100 : null, ownerName, mine: m.ownerId === u.id };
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

  const uptime = (await db().execute(sql`
    SELECT
      (100.0 * count(*) FILTER (WHERE ok AND checked_at > now() - interval '24 hours') / NULLIF(count(*) FILTER (WHERE checked_at > now() - interval '24 hours'), 0))::float AS d1,
      (100.0 * count(*) FILTER (WHERE ok) / NULLIF(count(*), 0))::float AS d7
    FROM checks WHERE monitor_id = ${id} AND checked_at > now() - interval '7 days'
  `)) as unknown as Array<{ d1: number | null; d7: number | null }>;

  const codes = (await db().execute(sql`
    SELECT coalesce(status_code::text, category::text) AS code, count(*)::int AS n
    FROM checks WHERE monitor_id = ${id} AND checked_at > now() - interval '24 hours'
    GROUP BY 1 ORDER BY 2 DESC LIMIT 8
  `)) as unknown as Array<{ code: string; n: number }>;

  const recent = await db().select().from(checks).where(eq(checks.monitorId, id)).orderBy(desc(checks.checkedAt)).limit(40);
  const incs = await db().select().from(incidents).where(eq(incidents.monitorId, id)).orderBy(desc(incidents.startedAt)).limit(20);

  return { ...row.m, state: row.s, series, uptime: uptime[0] ?? { d1: null, d7: null }, codes, recent, incidents: incs };
}

/** Your own alert recipients (alerts for your sites go to this list). */
export async function listRecipients(u: Pick<AuthUser, "id">) {
  return db().select().from(recipients).where(eq(recipients.ownerId, u.id)).orderBy(recipients.name);
}
