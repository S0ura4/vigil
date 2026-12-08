import { upstream } from "@/lib/queries";
import { ago } from "@/lib/format";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

const TONE: Record<string, { dot: string; pill: string; label: string }> = {
  none: { dot: "up", pill: "ok", label: "Operational" },
  minor: { dot: "pending", pill: "warn", label: "Minor issues" },
  major: { dot: "down", pill: "bad", label: "Major outage" },
  critical: { dot: "down", pill: "bad", label: "Critical outage" },
  unknown: { dot: "unknown", pill: "", label: "Not polled" },
};

export default async function UpstreamPage() {
  const rows = await upstream();
  return (
    <>
      <AutoRefresh seconds={30} />
      <div className="head">
        <div>
          <h1>Upstream services</h1>
          <p>Official status from each provider, polled every ~90s. Transitions alert you; Microsoft issues also go to Telegram.</p>
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(420px, 100%), 1fr))" }}>
        {rows.map(({ p, s }) => {
          const t = TONE[s?.indicator ?? "unknown"] ?? TONE.unknown;
          return (
            <div key={p.id} className="card section">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                <span className={`dot ${t.dot}`} />
                <b style={{ fontSize: 15 }}>{p.name}</b>
                <span className={`pill ${t.pill}`} style={{ marginLeft: "auto" }}>{t.label}</span>
              </div>
              {s?.activeIncidents?.length ? (
                <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
                  {s.activeIncidents.slice(0, 6).map((i, n) => (
                    <li key={n}>
                      {i.url ? <a href={i.url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{i.title}</a> : i.title}
                      {i.component && <span style={{ color: "var(--text-3)" }}> · {i.component}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <div style={{ color: "var(--text-2)" }}>{s?.description || (p.id === "m365" ? "Needs Graph + ServiceHealth.Read.All (M365_SERVICE_HEALTH=true)" : "Waiting for first poll")}</div>
              )}
              <div style={{ marginTop: 14, fontSize: 12, color: "var(--text-3)", display: "flex", gap: 12 }}>
                <span>checked {ago(s?.checkedAt)}</span>
                {s?.changedAt && <span>changed {ago(s.changedAt)}</span>}
                {s?.error && <span style={{ color: "var(--bad)" }}>poll error: {s.error}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
