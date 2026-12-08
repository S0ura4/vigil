import { headers } from "next/headers";
import { getSql } from "@vigil/db";
import { currentUser } from "@/lib/auth";
import { listMonitors } from "@/lib/queries";
import { EmailTester } from "@/components/EmailTester";
import { alertTz } from "@/lib/alerts";

export const dynamic = "force-dynamic";

type LogRow = {
  id: number; at: string; channel: string; kind: string; subject: string; targets: string[];
  ok: boolean; error: string | null; info: string | null; site: string | null; by: string | null;
};

export default async function AlertsPage() {
  const me = await currentUser(await headers());
  if (!me) return null;
  const q = getSql();
  const [sites, mine, log] = await Promise.all([
    listMonitors(me),
    q<Array<{ email: string }>>`SELECT email FROM recipients WHERE owner_id = ${me.id} AND active ORDER BY email`,
    // Admins see every delivery; others see deliveries for sites they can see, plus their own test sends.
    q<LogRow[]>`
      SELECT a.id, a.at, a.channel, a.kind, a.subject, a.targets, a.ok, a.error, a.info, m.name AS site, u.username AS by
      FROM alert_log a
      LEFT JOIN monitors m ON m.id = a.monitor_id
      LEFT JOIN users u ON u.id = a.requested_by
      WHERE ${me.role === "admin"}
         OR a.requested_by = ${me.id}
         OR m.owner_id = ${me.id}
         OR EXISTS (SELECT 1 FROM monitor_shares s WHERE s.monitor_id = a.monitor_id AND s.user_id = ${me.id})
      ORDER BY a.at DESC LIMIT 400`,
  ]);
  const real = log.filter((r) => r.kind !== "test").slice(0, 100);
  const tests = log.filter((r) => r.kind === "test").slice(0, 100);
  const tz = alertTz();
  const when = (d: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(d));
  const sender = me.role === "admin" ? (process.env.SMTP_HOST ? `${process.env.SMTP_FROM || process.env.SMTP_USER} via ${process.env.SMTP_HOST}:${process.env.SMTP_PORT ?? 587}` : process.env.GRAPH_SENDER ? `${process.env.GRAPH_SENDER} via Microsoft Graph` : "not configured") : null;

  return (
    <>
      <div className="head">
        <div>
          <h1>Alerts &amp; email test</h1>
          <p>Preview every alert email, send yourself a test, and see exactly what happened to each delivery.{sender && <> Sending from <span className="mono">{sender}</span>.</>}</p>
        </div>
      </div>

      <EmailTester
        sites={sites.map((s) => ({ id: s.id, name: s.name }))}
        myRecipients={mine.map((r) => r.email)}
        canSend={me.role !== "viewer"}
      />

      {/* Two collapsed logs: real alerts vs. test sends. The summary line says whether anything needs a look. */}
      <div className="disclosures" style={{ marginTop: "var(--gap)" }}>
        <LogSection title="Real alerts" hint="down / still down / back up / upstream" rows={real} when={when} />
        <LogSection title="Test emails" hint="sent from this page" rows={tests} when={when} />
      </div>
      <p className="dim" style={{ fontSize: 12, margin: "8px 2px 0" }}>Last 100 of each, newest first, times in {tz}. Kept for 90 days.</p>
    </>
  );
}

function LogSection({ title, hint, rows, when }: { title: string; hint: string; rows: LogRow[]; when: (d: string) => string }) {
  const failed = rows.filter((r) => !r.ok).length;
  return (
    <details className="card disclosure">
      <summary>
        <span className="disc-title">{title}</span>
        <span className="disc-meta">
          {rows.length ? `${rows.length} sent · last ${when(rows[0].at)}` : `nothing yet · ${hint}`}
        </span>
        {failed > 0 && <span className="pill bad" style={{ marginLeft: "auto" }}>{failed} failed</span>}
      </summary>
      <div className="disclosure-body">
        <div className="table-wrap">
          <table className="table log-table">
            <thead><tr><th>When</th><th>Email</th><th>To</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono" style={{ whiteSpace: "nowrap", color: "var(--text-2)" }}>{when(r.at)}</td>
                  <td>
                    <div className="log-subj"><span className={`pill kind-${r.kind}`}>{r.kind === "reminder" ? "still down" : r.kind}</span> {r.subject}</div>
                    <div className="dim" style={{ fontSize: 12 }}>{r.site ?? (r.kind === "upstream" ? "upstream provider" : "—")}{r.by ? ` · test by ${r.by}` : ""} · via {r.channel === "outlook" ? "email" : r.channel}</div>
                  </td>
                  <td title={r.targets.join(", ")} style={{ fontSize: 13 }}>{r.targets.length === 1 ? r.targets[0] : `${r.targets.length} people`}</td>
                  <td>
                    {r.ok ? <span className="pill ok">Delivered</span> : <span className="pill bad">Failed</span>}
                    {r.error && <div className="log-detail bad mono">{r.error}</div>}
                    {r.ok && r.info && <div className="log-detail mono" title={r.info}>{r.info}</div>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={4} className="empty">Nothing sent yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
