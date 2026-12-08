import Link from "next/link";
import { notFound } from "next/navigation";
import { monitorDetail } from "@/lib/queries";
import { ago, categoryLabel, categoryTone, duration, pct } from "@/lib/format";
import { LatencyChart } from "@/components/viz";
import { AutoRefresh } from "@/components/AutoRefresh";
import { MonitorActions } from "@/components/MonitorActions";
import { TagEditor } from "@/components/TagEditor";
import { SiteIntel } from "@/components/SiteIntel";
import { eq } from "drizzle-orm";
import { siteIntel } from "@vigil/db";
import { db } from "@/lib/db";
import { headers } from "next/headers";
import { currentUser } from "@/lib/auth";
import { monitorAccess } from "@/lib/access";
import { SharePanel } from "@/components/SharePanel";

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

  const status = m.paused ? "paused" : m.state?.status ?? "unknown";
  const totalCodes = m.codes.reduce((a, c) => a + c.n, 0) || 1;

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
          {access.edit ? <TagEditor id={m.id} tags={m.tags ?? []} /> : m.tags?.length ? <div className="tags">{m.tags.map((t) => <span key={t} className="chip">#{t}</span>)}</div> : null}
          {!access.owner && <p className="dim" style={{ fontSize: 12, marginTop: 6 }}>{access.sharedEdit === null ? "Admin view" : access.sharedEdit ? "Shared with you · you can edit" : "Shared with you · view only"}</p>}
        </div>
        {access.edit && <MonitorActions id={m.id} paused={m.paused} canDelete={access.manage} />}
      </div>

      <div className="kpis kpis-4">
        <div className="card kpi"><div className="label">Status</div><div className={`value ${status === "down" ? "bad" : status === "up" ? "ok" : ""}`} style={{ fontSize: 20 }}>{status.toUpperCase()}</div><div className="sub">for {duration(m.state?.lastChangeAt)}</div></div>
        <div className="card kpi"><div className="label">Uptime 24h</div><div className="value">{pct(m.uptime.d1)}</div></div>
        <div className="card kpi"><div className="label">Uptime 7d</div><div className="value">{pct(m.uptime.d7)}</div></div>
        <div className="card kpi"><div className="label">Last response</div><div className="value">{m.state?.lastLatencyMs ?? "—"}<span style={{ fontSize: 13, color: "var(--text-3)" }}> ms</span></div><div className="sub">{ago(m.state?.lastCheckedAt)}</div></div>
      </div>

      {status === "down" && m.state?.lastError && (
        <div className="card section" style={{ borderColor: "rgba(239,107,107,.35)" }}>
          <h2>Why it is down</h2>
          <code className="mono" style={{ fontSize: 12, color: "var(--bad)", wordBreak: "break-all" }}>{categoryLabel(m.state.category)}{m.state.lastStatusCode ? ` (${m.state.lastStatusCode})` : ""} · {m.state.lastError}</code>
        </div>
      )}

      <div className="card section">
        <h2>Response time · 24h</h2>
        <LatencyChart series={m.series} />
      </div>

      {/* Detail on demand: closed by default so the page reads at a glance. */}
      <div className="disclosures">
        <details className="card disclosure">
          <summary><span className="disc-title">Recent checks</span><span className="disc-meta">last {m.recent.length} checks · response codes</span></summary>
          <div className="disclosure-body split">
            <div>
              <h3 className="disc-h">Responses · 24h</h3>
              <div className="codes">
                {m.codes.map((c) => {
                  const n = Number(c.code);
                  const color = !Number.isNaN(n) && n < 400 ? "var(--ok)" : !Number.isNaN(n) && n < 500 ? "var(--warn)" : "var(--bad)";
                  return (
                    <div className="row" key={c.code}>
                      <span className="mono">{Number.isNaN(n) ? categoryLabel(c.code) : c.code}</span>
                      <div className="track"><div className="fill" style={{ width: `${(c.n / totalCodes) * 100}%`, background: color }} /></div>
                      <span className="mono" style={{ textAlign: "right", color: "var(--text-2)" }}>{c.n}</span>
                    </div>
                  );
                })}
                {m.codes.length === 0 && <span style={{ color: "var(--text-3)" }}>No checks yet.</span>}
              </div>
              {m.state?.lastError && status !== "down" && (
                <>
                  <h3 className="disc-h" style={{ marginTop: 18 }}>Last error</h3>
                  <code className="mono" style={{ fontSize: 12, color: "var(--bad)", wordBreak: "break-all" }}>{m.state.lastError}</code>
                </>
              )}
            </div>
            <div className="table-wrap">
              <table className="table compact">
                <thead><tr><th>Time</th><th>Result</th><th>Code</th><th style={{ textAlign: "right" }}>ms</th></tr></thead>
                <tbody>
                  {m.recent.map((c) => (
                    <tr key={c.id}>
                      <td className="mono" style={{ color: "var(--text-2)" }}>{new Date(c.checkedAt).toLocaleTimeString("en-GB")}</td>
                      <td><span className={`pill ${categoryTone(c.category)}`}>{categoryLabel(c.category)}</span></td>
                      <td className="mono">{c.statusCode ?? "—"}</td>
                      <td className="mono" style={{ textAlign: "right" }}>{c.latencyMs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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

        {access.manage && (
          <details className="card disclosure">
            <summary><span className="disc-title">Sharing</span><span className="disc-meta">who else can see this site</span></summary>
            <div className="disclosure-body"><SharePanel id={m.id} /></div>
          </details>
        )}
      </div>
    </>
  );
}
