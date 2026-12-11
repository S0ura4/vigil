import Link from "next/link";
import { notFound } from "next/navigation";
import { monitorDetail } from "@/lib/queries";
import { ago, categoryLabel, duration, pct } from "@/lib/format";
import { LatencyChart } from "@/components/viz";
import { AutoRefresh } from "@/components/AutoRefresh";
import { MonitorActions } from "@/components/MonitorActions";
import { TagEditor } from "@/components/TagEditor";
import { SiteIntel } from "@/components/SiteIntel";
import { eq } from "drizzle-orm";
import { siteIntel } from "@vigil/db";
import { db } from "@/lib/db";
import { getSql } from "@vigil/db";
import { headers } from "next/headers";
import { currentUser } from "@/lib/auth";
import { monitorAccess } from "@/lib/access";
import { SiteRecipients } from "@/components/SiteRecipients";
import { SharePanel } from "@/components/SharePanel";
import { ServerPanel } from "@/components/ServerPanel";
import { CheckTimeline, HourStrip } from "@/components/CheckTimeline";
import { explain } from "@vigil/db/explain";
import type { CheckDetail } from "@vigil/db/explain";

export const dynamic = "force-dynamic";

export default async function MonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const me = await currentUser(await headers());
  const access = me ? await monitorAccess(me, id) : null;
  if (!access?.view) notFound(); // also hides that the site exists
  const m = await monitorDetail(id);
  if (!m) notFound();
  const [intel] = await db().select().from(siteIntel).where(eq(siteIntel.monitorId, m.id));
  const [[recip], [{ n: shareCount }]] = await Promise.all([
    getSql()<Array<{ total: number; muted: number }>>`
      WITH owners AS (SELECT owner_id AS uid FROM monitors WHERE id = ${m.id} AND owner_id IS NOT NULL
                      UNION SELECT user_id FROM monitor_shares WHERE monitor_id = ${m.id} AND co_owner),
           e AS (SELECT DISTINCT lower(r.email) AS email FROM recipients r JOIN owners o ON o.uid = r.owner_id WHERE r.active)
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE email IN (SELECT email FROM monitor_recipient_mutes WHERE monitor_id = ${m.id}))::int AS muted FROM e`,
    getSql()<Array<{ n: number }>>`SELECT count(*)::int AS n FROM monitor_shares WHERE monitor_id = ${m.id} AND NOT co_owner`,
  ]);
  const owners = me?.role === "admin"
    ? await getSql()<Array<{ username: string; co: boolean }>>`
        SELECT u.username, false AS co FROM monitors mm JOIN users u ON u.id = mm.owner_id WHERE mm.id = ${m.id}
        UNION ALL SELECT u.username, true FROM monitor_shares s JOIN users u ON u.id = s.user_id WHERE s.monitor_id = ${m.id} AND s.co_owner`
    : [];

  // Fails for Vigil but works from the second location: say so, instead of leaving an unexplained "pending".
  const [elsewhere] = !m.paused && m.state?.status === "pending"
    ? await getSql()<Array<{ code: number | null; ms: number | null }>>`
        SELECT c.status_code AS code, c.latency_ms AS ms FROM second_checks c JOIN agents a ON a.id = c.agent_id AND a.checker
        WHERE c.monitor_id = ${m.id} AND c.fails = 0 AND c.skipped IS NULL AND c.checked_at > now() - interval '3 minutes'`
    : [];
  const status = m.paused ? "paused" : m.state?.status ?? "unknown";

  return (
    <>
      <AutoRefresh seconds={20} />
      <div className="head">
        <div>
          <p style={{ margin: "0 0 6px" }}><Link href="/" style={{ color: "var(--text-3)" }}>← Overview</Link></p>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className={`dot ${status}`} /> {m.name}
          </h1>
          <p className="mono" style={{ fontSize: 13 }}>{m.method} {m.url} · every {m.intervalSec}s</p>
          {owners.length > 0 && <span className="owner-chip" title="Who added this site. Everyone shares one history; alerts go to every owner.">{owners.length > 1 ? "owners" : "owner"} {owners.map((o) => o.username).join(" · ")}</span>}
          {access.edit ? <TagEditor id={m.id} tags={m.tags ?? []} /> : m.tags?.length ? <div className="tags">{m.tags.map((t) => <span key={t} className="chip">{t}</span>)}</div> : null}
          {!access.owner && !access.coOwner && <p className="dim" style={{ fontSize: 12, marginTop: 6 }}>{access.sharedEdit === null ? "Admin view" : access.sharedEdit ? "Shared with you · you can edit" : "Shared with you · view only"}</p>}
        </div>
        {access.edit && <MonitorActions id={m.id} paused={m.paused} canDelete={access.manage || access.coOwner} unlinkOnly={access.coOwner && !access.manage} />}
      </div>

      <div className="kpis kpis-4 kpis-sm">
        <div className="card kpi"><div className="label">Status</div><div className={`value ${status === "down" ? "bad" : status === "up" ? "ok" : ""}`} >{status.toUpperCase()}</div><div className="sub">for {duration(m.state?.lastChangeAt)}</div></div>
        <div className="card kpi"><div className="label">Uptime 24h</div><div className="value">{pct(m.uptime.d1)}</div></div>
        <div className="card kpi"><div className="label">Uptime 7d</div><div className="value">{pct(m.uptime.d7)}</div></div>
        <div className="card kpi"><div className="label">Last response</div><div className="value">{m.state?.lastLatencyMs ?? "—"}<span className="unit"> ms</span></div><div className="sub">{ago(m.state?.lastCheckedAt)}</div></div>
      </div>

      {elsewhere && (
        <div className="backoff-note">
          <b>Works from our second location.</b> Vigil&apos;s own check fails{m.state?.lastError ? <> ({m.state.lastError})</> : null}, but the site answers from elsewhere{elsewhere.ms ? ` in ${elsewhere.ms} ms` : ""}, so it is not marked down and nobody is emailed.
        </div>
      )}

      {m.state?.backoffSec && !m.paused && !elsewhere ? (
        <div className="backoff-note">
          <b>Going easy on this server.</b> While it keeps failing, Vigil checks every {m.state.backoffSec >= 120 ? `${Math.round(m.state.backoffSec / 60)} minutes` : `${m.state.backoffSec} seconds`} instead of every {m.intervalSec}s
          {m.state.nextCheckAt ? <> (next check {new Date(m.state.nextCheckAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })})</> : null}. It goes back to normal as soon as the site answers.
        </div>
      ) : null}

      {status === "down" && m.state?.lastError && (
        <div className="card section" style={{ borderColor: "rgba(239,107,107,.35)" }}>
          <h2>Why it is down</h2>
          <p style={{ margin: "0 0 8px" }}>{explain({ category: m.state.category ?? "connection", statusCode: m.state.lastStatusCode, error: m.state.lastError, detail: m.state.lastDetail as CheckDetail | null }, m.timeoutMs)}</p>
          <code className="mono" style={{ fontSize: 12, color: "var(--bad)", wordBreak: "break-all" }}>{m.state.lastError}</code>
        </div>
      )}

      <div className="card section chart-card">
        <h2>Response time · 24h</h2>
        <LatencyChart series={m.series} width={1400} height={170} />
      </div>

      {/* Detail on demand: closed by default so the page reads at a glance. */}
      <div className="disclosures">
        {me?.role === "admin" && (
          <details className="card disclosure">
            <summary><span className="disc-title">Server</span><span className="disc-meta">logs, containers, memory and disk, seen from the inside</span></summary>
            <div className="disclosure-body"><ServerPanel id={m.id} /></div>
          </details>
        )}

        <details className="card disclosure">
          <summary>
            <span className="disc-title">Recent checks</span>
            <span className="disc-meta">{m.state?.lastCheckedAt ? `last ${m.state.lastStatusCode ?? m.state.category} · ${m.state.lastLatencyMs} ms · ${ago(m.state.lastCheckedAt)}` : "no checks yet"}</span>
            <HourStrip hours={m.hours} compact />
          </summary>
          <div className="disclosure-body">
            {m.state?.lastError && status !== "down" && (
              <p className="dim" style={{ fontSize: 13, margin: "0 0 14px" }}>Last error: <span className="mono" style={{ color: "var(--bad)" }}>{m.state.lastError}</span></p>
            )}
            <CheckTimeline hours={m.hours} runs={m.runs} days={m.days} uptime={m.uptime} codes={m.codes} />
          </div>
        </details>

        <details className="card disclosure" open={m.incidents.some((i) => !i.endedAt)}>
          <summary><span className="disc-title">Incidents</span><span className="disc-meta">{m.incidents.length ? `${m.incidents.length} recorded${m.incidents.some((i) => !i.endedAt) ? " · 1 ongoing" : ""}` : "none recorded"}</span></summary>
          <div className="disclosure-body">
            {m.incidents.length === 0 && <span style={{ color: "var(--text-3)" }}>No incidents recorded.</span>}
            <div style={{ display: "grid", gap: 10 }}>
              {m.incidents.map((i) => (
                <div key={i.id} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span className={`dot ${i.endedAt ? "unknown" : "down"}`} />
                  <div>
                    <div>{categoryLabel(i.category)} {i.statusCode ? <span className="mono">({i.statusCode})</span> : null}</div>
                    <div style={{ color: "var(--text-3)", fontSize: 12 }}>
                      {new Date(i.startedAt).toLocaleString("en-GB")} · {i.endedAt ? duration(i.startedAt, i.endedAt) : `ongoing ${duration(i.startedAt)}`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </details>

        <details className="card disclosure">
          <summary><span className="disc-title">Site details</span><span className="disc-meta">DNS, CDN, hosting, TLS, domain</span></summary>
          <div className="disclosure-body"><SiteIntel id={m.id} row={intel ?? null} canRefresh={access.edit} /></div>
        </details>

        {(access.manage || (access.coOwner && me?.role !== "viewer")) && (
          <details className="card disclosure">
            <summary>
              <span className="disc-title">Alerts &amp; sharing</span>
              <span className="disc-meta">{recip.total ? `${recip.total - recip.muted} of ${recip.total} recipients get emails` : "no recipients yet"}{shareCount ? ` · shared with ${shareCount}` : ""}</span>
            </summary>
            <div className="disclosure-body">
              <h3 className="sub-h">Who gets emails</h3>
              <SiteRecipients id={m.id} showLists={owners.length > 1 || me?.role === "admin"} />
              {access.manage && (
                <>
                  <h3 className="sub-h" style={{ marginTop: 22 }}>Who can see this site</h3>
                  <SharePanel id={m.id} />
                </>
              )}
            </div>
          </details>
        )}
      </div>
    </>
  );
}
