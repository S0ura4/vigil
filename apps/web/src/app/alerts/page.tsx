import Link from "next/link";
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

const PER = 10;

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ rp?: string; tp?: string }> }) {
  const sp = await searchParams;
  const rp = Math.max(1, Number.parseInt(sp.rp ?? "1", 10) || 1);
  const tp = Math.max(1, Number.parseInt(sp.tp ?? "1", 10) || 1);
  const me = await currentUser(await headers());
  if (!me) return null;
  const q = getSql();
  // Admins see every delivery; others see deliveries for sites they can see, plus their own test sends.
  const scope = q`(${me.role === "admin"}
         OR a.requested_by = ${me.id}
         OR m.owner_id = ${me.id}
         OR EXISTS (SELECT 1 FROM monitor_shares s WHERE s.monitor_id = a.monitor_id AND s.user_id = ${me.id}))`;
  // One page of one section, plus its totals (for the summary line and the pager).
  const page = async (test: boolean, n: number) => {
    const kind = test ? q`a.kind = 'test'` : q`a.kind <> 'test'`;
    const [rows, [tot]] = await Promise.all([
      q<LogRow[]>`
        SELECT a.id, a.at, a.channel, a.kind, a.subject, a.targets, a.ok, a.error, a.info, m.name AS site, u.username AS by
        FROM alert_log a LEFT JOIN monitors m ON m.id = a.monitor_id LEFT JOIN users u ON u.id = a.requested_by
        WHERE ${kind} AND ${scope} ORDER BY a.at DESC, a.id DESC LIMIT ${PER} OFFSET ${(n - 1) * PER}`,
      q<Array<{ total: number; failed: number; last: string | null }>>`
        SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT a.ok)::int AS failed, max(a.at) AS last
        FROM alert_log a LEFT JOIN monitors m ON m.id = a.monitor_id WHERE ${kind} AND ${scope}`,
    ]);
    return { rows, page: n, pages: Math.max(1, Math.ceil(tot.total / PER)), ...tot };
  };
  const [sites, mine, real, tests] = await Promise.all([
    listMonitors(me),
    q<Array<{ email: string }>>`SELECT email FROM recipients WHERE owner_id = ${me.id} AND active ORDER BY email`,
    page(false, rp),
    page(true, tp),
  ]);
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
        <LogSection id="real-log" title="Real alerts" hint="down / still down / back up / upstream" data={real} when={when}
          open={!!sp.rp} href={(n) => `/alerts?${new URLSearchParams({ ...(n > 1 ? { rp: String(n) } : { rp: "1" }), ...(sp.tp ? { tp: sp.tp } : {}) })}#real-log`} />
        <LogSection id="test-log" title="Test emails" hint="sent from this page" data={tests} when={when}
          open={!!sp.tp} href={(n) => `/alerts?${new URLSearchParams({ ...(sp.rp ? { rp: sp.rp } : {}), tp: String(n) })}#test-log`} />
      </div>
      <p className="dim" style={{ fontSize: 12, margin: "8px 2px 0" }}>Newest first, {PER} per page, times in {tz}. Kept for 90 days.</p>
    </>
  );
}

type Section = { rows: LogRow[]; page: number; pages: number; total: number; failed: number; last: string | null };

function LogSection({ id, title, hint, data, when, open, href }: {
  id: string; title: string; hint: string; data: Section; when: (d: string) => string; open: boolean; href: (n: number) => string;
}) {
  const { rows, page, pages, total, failed, last } = data;
  return (
    <details className="card disclosure" id={id} open={open}>
      <summary>
        <span className="disc-title">{title}</span>
        <span className="disc-meta">{total ? `${total} sent${last ? ` · last ${when(last)}` : ""}` : `nothing yet · ${hint}`}</span>
        {failed > 0 && <span className="pill bad" style={{ marginLeft: "auto" }}>{failed} failed</span>}
      </summary>
      <div className="disclosure-body">
        <div className="table-wrap">
          <table className="table log-table">
            <thead><tr><th>When</th><th>Email</th><th>To</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono log-when">{when(r.at)}</td>
                  <td className="log-email">
                    <div className="log-subj"><span className={`pill kind-${r.kind}`}>{r.kind === "reminder" ? "still down" : r.kind}</span> {r.subject}</div>
                    <div className="dim" style={{ fontSize: 12 }}>{r.site ?? (r.kind === "upstream" ? "upstream provider" : "—")}{r.by ? ` · test by ${r.by}` : ""} · via {r.channel === "outlook" ? "email" : r.channel}</div>
                  </td>
                  <td className="log-to" title={r.targets.join(", ")}>{r.targets.length === 1 ? r.targets[0] : `${r.targets.length} people`}</td>
                  <td className="log-result">
                    {r.ok ? <span className="pill ok">Delivered</span> : <span className="pill bad">Failed</span>}
                    {r.error && <div className="log-detail bad mono">{r.error}</div>}
                    {r.ok && r.info && <div className="log-detail mono" title={r.info}>{r.info}</div>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={4} className="empty">{total ? "No sends on this page." : "Nothing sent yet."}</td></tr>}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <nav className="pager" aria-label={`${title} pages`}>
            {page > 1 ? <Link className="btn" href={href(page - 1)} scroll={false}>← Newer</Link> : <span className="btn" aria-disabled>← Newer</span>}
            <span className="dim">Page {page} of {pages}</span>
            {page < pages ? <Link className="btn" href={href(page + 1)} scroll={false}>Older →</Link> : <span className="btn" aria-disabled>Older →</span>}
          </nav>
        )}
      </div>
    </details>
  );
}
