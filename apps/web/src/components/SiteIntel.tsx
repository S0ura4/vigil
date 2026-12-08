import type { SiteIntelData } from "@vigil/db/intel";
import { ago } from "@/lib/format";
import { IntelRefresh } from "./IntelRefresh";

type Row = { data: Partial<SiteIntelData>; error: string | null; fetchedAt: Date | string } | null;

const fmtDate = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric" }) : "—");
const List = ({ items, empty = "—" }: { items?: (string | undefined | null)[]; empty?: string }) => {
  const xs = (items ?? []).filter(Boolean) as string[];
  return xs.length ? <div className="kv-list">{xs.map((x, i) => <code key={i} className="mono">{x}</code>)}</div> : <span className="dim">{empty}</span>;
};
const KV = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="kv"><span className="k">{k}</span><span className="v">{children}</span></div>
);

/** "Extras" panel on a monitor page: open-source details about the site (approximate). */
export function SiteIntel({ id, row }: { id: string; row: Row }) {
  const d = row?.data as SiteIntelData | undefined;
  const has = d && d.host;

  return (
    <div className="card section" style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>Extras · site details</h2>
        <span className="dim" style={{ fontSize: 12 }}>
          {has ? `gathered ${ago(row!.fetchedAt)} · approximate, from public DNS / RDAP / headers` : row?.error ? `last attempt failed: ${row.error}` : "not gathered yet"}
        </span>
        <span style={{ marginLeft: "auto" }}><IntelRefresh id={id} auto={!row} /></span>
      </div>

      {!has ? (
        <div className="dim">Gathering DNS records, CDN, hosting, domain and TLS details…</div>
      ) : (
        <div className="intel-grid">
          <div className="intel-card">
            <h3>Network &amp; CDN</h3>
            <KV k="CDN / proxy">
              {d.cdn?.length ? d.cdn.map((c) => (
                <div key={c.name}><span className="pill info">{c.name}</span> <span className="dim" style={{ fontSize: 12 }}>{c.evidence.join(" · ")}</span></div>
              )) : <span className="dim">None detected (served directly)</span>}
            </KV>
            <KV k="Hosting">
              {d.hosting ? <>{d.hosting.name}{d.hosting.note && <div className="dim" style={{ fontSize: 12 }}>{d.hosting.note}</div>}</> : <span className="dim">—</span>}
            </KV>
            <KV k="IP addresses">
              {d.ips?.length ? d.ips.map((i) => (
                <div key={i.ip}><code className="mono">{i.ip}</code> <span className="dim" style={{ fontSize: 12 }}>
                  {[i.asn && `AS${i.asn}`, i.asOrg, i.prefix, i.country].filter(Boolean).join(" · ")}
                </span></div>
              )) : <span className="dim">—</span>}
            </KV>
            {d.dns?.aaaa?.length ? <KV k="IPv6"><List items={d.dns.aaaa} /></KV> : null}
            {d.dns?.cname?.length ? <KV k="CNAME chain"><List items={d.dns.cname} /></KV> : null}
          </div>

          <div className="intel-card">
            <h3>Domain</h3>
            <KV k="Domain"><code className="mono">{d.apex}</code></KV>
            <KV k="Registrar">{d.domain?.registrar ?? <span className="dim">{d.errors?.rdap ? "not available (no public RDAP)" : "—"}</span>}</KV>
            <KV k="Registered">{fmtDate(d.domain?.created)}</KV>
            <KV k="Expires">
              {d.domain?.expires ? <>{fmtDate(d.domain.expires)} <span className="dim">({Math.round((new Date(d.domain.expires).getTime() - Date.now()) / 86_400_000)} days)</span></> : "—"}
            </KV>
            <KV k="Nameservers"><List items={d.dns?.ns?.length ? d.dns.ns : d.domain?.nameservers} /></KV>
            {d.domain?.status?.length ? <KV k="Status"><List items={d.domain.status} /></KV> : null}
          </div>

          <div className="intel-card">
            <h3>Email</h3>
            <KV k="Provider">{d.email?.provider ?? <span className="dim">No MX records (domain receives no mail)</span>}</KV>
            <KV k="MX"><List items={d.dns?.mx?.map((m) => `${m.priority} ${m.exchange}`)} /></KV>
            <KV k="SPF">{d.email?.spf ? <code className="mono wrap">{d.email.spf}</code> : <span className="pill warn">missing</span>}</KV>
            <KV k="DMARC">
              {d.email?.dmarc ? <><span className={`pill ${d.email.dmarcPolicy === "none" ? "warn" : "ok"}`}>p={d.email.dmarcPolicy ?? "?"}</span> <code className="mono wrap" style={{ fontSize: 11 }}>{d.email.dmarc}</code></> : <span className="pill warn">missing</span>}
            </KV>
            {d.verifications?.length ? <KV k="Verified with">{d.verifications.map((v) => <span key={v} className="chip" style={{ marginRight: 4 }}>{v}</span>)}</KV> : null}
          </div>

          <div className="intel-card">
            <h3>TLS certificate</h3>
            {d.tls ? (
              <>
                <KV k="Issuer">{d.tls.issuer || "—"}</KV>
                <KV k="Subject"><code className="mono">{d.tls.subject ?? "—"}</code></KV>
                <KV k="Valid until">
                  {fmtDate(d.tls.validTo)}{" "}
                  {d.tls.daysLeft !== undefined && <span className={`pill ${d.tls.daysLeft < 14 ? "bad" : d.tls.daysLeft < 30 ? "warn" : "ok"}`}>{d.tls.daysLeft} days</span>}
                </KV>
                <KV k="Protocol">{d.tls.protocol ?? "—"}</KV>
                <KV k="Covers"><List items={d.tls.sans?.slice(0, 8)} /></KV>
              </>
            ) : <span className="dim">No HTTPS certificate read</span>}
          </div>

          <div className="intel-card">
            <h3>Web server &amp; tech</h3>
            <KV k="Response">{d.http ? <><code className="mono">{d.http.status}</code> <span className="dim">in {d.http.timingMs} ms</span></> : <span className="dim">{d.errors?.http ?? "—"}</span>}</KV>
            {d.http?.redirects?.length ? <KV k="Redirects"><List items={[...d.http.redirects, `→ ${d.http.finalUrl}`]} /></KV> : null}
            <KV k="Server">{d.http?.server ?? <span className="dim">hidden</span>}</KV>
            {d.http?.poweredBy ? <KV k="Powered by">{d.http.poweredBy}</KV> : null}
            <KV k="Detected">{d.tech?.length ? d.tech.map((t) => <span key={t} className="chip" style={{ marginRight: 4, marginBottom: 4 }}>{t}</span>) : <span className="dim">—</span>}</KV>
          </div>

          <div className="intel-card">
            <h3>Security checks</h3>
            <div className="checks">
              {Object.entries(d.security ?? {}).map(([k, ok]) => (
                <div key={k} className="check"><span className={ok ? "ok-t" : "bad-t"}>{ok ? "✓" : "✗"}</span> {k}</div>
              ))}
            </div>
          </div>

          <div className="intel-card wide">
            <h3>DNS records</h3>
            <table className="table compact">
              <tbody>
                {([
                  ["A", d.dns?.a], ["AAAA", d.dns?.aaaa], ["CNAME", d.dns?.cname], ["NS", d.dns?.ns],
                  ["MX", d.dns?.mx?.map((m) => `${m.priority} ${m.exchange}`)], ["TXT", d.dns?.txt], ["CAA", d.dns?.caa],
                  ["SOA", d.dns?.soa ? [`${(d.dns.soa as any).nsname} ${(d.dns.soa as any).hostmaster} serial ${(d.dns.soa as any).serial}`] : []],
                  ["DMARC", d.dns?.dmarc ? [d.dns.dmarc] : []],
                ] as Array<[string, string[] | undefined]>).filter(([, v]) => v?.length).map(([t, v]) => (
                  <tr key={t}><td className="mono" style={{ width: 70, color: "var(--text-3)", verticalAlign: "top" }}>{t}</td><td><List items={v} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>

          {d.http?.headers && Object.keys(d.http.headers).length ? (
            <div className="intel-card wide">
              <h3>Response headers (selected)</h3>
              <table className="table compact">
                <tbody>
                  {Object.entries(d.http.headers).map(([k, v]) => (
                    <tr key={k}><td className="mono" style={{ width: "min(240px, 40%)", color: "var(--text-3)" }}>{k}</td><td className="mono wrap" style={{ fontSize: 12 }}>{v}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
