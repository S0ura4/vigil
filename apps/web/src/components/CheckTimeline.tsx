import { CATEGORY_LABEL, reasonPhrase } from "@vigil/db/explain";
import type { CheckCategory } from "@vigil/db";

const TZ = process.env.ALERT_TZ || "UTC";
const clock = (d: string | Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(d));
const dayLabel = (d: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${d}T00:00:00Z`));
const pct = (n: number | null | undefined) => (n == null ? "—" : `${n >= 99.995 ? "100" : n.toFixed(2)}%`);

type Hour = { h: number; total: number; oks: number; slow: number; p50: number; fail: string | null };
type Run = { ok: boolean; category: string; status_code: number | null; from_at: string; to_at: string; n: number; avg_ms: number; max_ms: number; slow: number; error: string | null };
type Day = { day: string; total: number; oks: number; p50_ms: number | null; errors: Array<{ error: string; n: number }> };

function hourTone(x?: Hour) {
  if (!x || !x.total) return "none";
  if (x.oks === x.total) return x.slow * 2 > x.total ? "slow" : "ok";
  return x.oks / x.total >= 0.9 ? "part" : "bad";
}
function dayTone(d?: Day) {
  if (!d || !d.total) return "none";
  const u = (100 * d.oks) / d.total;
  return u >= 99.9 ? "ok" : u >= 99 ? "part" : u >= 95 ? "slow" : "bad";
}

/** 24 cells, oldest left. Compact (in the collapsed header) or full (with tooltips and axis). */
export function HourStrip({ hours, compact = false }: { hours: Hour[]; compact?: boolean }) {
  const by = new Map(hours.map((x) => [x.h, x]));
  const now = Date.now();
  return (
    <div className={`hstrip${compact ? " compact" : ""}`} aria-label="Last 24 hours, hour by hour">
      {Array.from({ length: 24 }, (_, i) => {
        const h = 23 - i;
        const x = by.get(h);
        const start = new Date(now - (h + 1) * 3600_000);
        const tip = x?.total
          ? `${clock(start)}–${clock(new Date(now - h * 3600_000))} · ${x.total} checks · ${x.total - x.oks ? `${x.total - x.oks} failed (${x.fail})` : "all OK"}${x.slow ? ` · ${x.slow} slow` : ""} · median ${x.p50} ms`
          : `${clock(start)} · no checks`;
        return <span key={h} className={`hcell ${hourTone(x)}`} title={tip} />;
      })}
    </div>
  );
}

export function CheckTimeline({ hours, runs, days, uptime, codes }: {
  hours: Hour[]; runs: Run[]; days: Day[];
  uptime: { d1: number | null; d7: number | null; d30: number | null; d90: number | null };
  codes: Array<{ code: string; n: number }>;
}) {
  const dayMap = new Map(days.map((d) => [d.day, d]));
  const today = new Date();
  const last90 = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (89 - i))).toISOString().slice(0, 10));
  const tracked = days.length;

  return (
    <div className="ctl">
      <section>
        <h3 className="disc-h">Last 24 hours · hour by hour</h3>
        <HourStrip hours={hours} />
        <div className="ctl-axis"><span>24h ago</span><span>12h</span><span>now</span></div>
        <div className="ctl-legend"><i className="ok" />all OK <i className="slow" />mostly slow <i className="part" />a few failures <i className="bad" />down <i className="none" />no data</div>
      </section>

      <section>
        <h3 className="disc-h">Activity · newest first</h3>
        <ol className="runs">
          {runs.map((r, i) => {
            const label = r.ok ? (r.slow * 2 > r.n ? "Slow" : "Healthy") : r.status_code ? `${r.status_code} ${reasonPhrase(r.status_code)}`.trim() : CATEGORY_LABEL[r.category as CheckCategory] ?? r.category;
            const tone = r.ok ? (r.slow * 2 > r.n ? "slow" : "ok") : "bad";
            return (
              <li key={i} className={`run ${tone}`}>
                <span className="run-time mono">{clock(r.from_at)}{r.n > 1 ? ` → ${i === 0 ? "now" : clock(r.to_at)}` : ""}</span>
                <span className="run-dot" />
                <span className="run-body">
                  <b>{label}</b>
                  <span className="dim"> · {r.n} {r.n === 1 ? "check" : "checks"} · avg {r.avg_ms} ms{r.ok && r.slow && r.slow * 2 <= r.n ? ` · ${r.slow} slow` : ""}</span>
                  {!r.ok && r.error && <span className="run-err mono">{r.error}</span>}
                </span>
              </li>
            );
          })}
          {runs.length === 0 && <li className="dim">No checks in the last 24 hours.</li>}
        </ol>
        {codes.length > 0 && (
          <div className="ctl-codes">
            {codes.map((c) => <span key={c.code} className={`chip mono ${/^[23]/.test(c.code) ? "" : "bad"}`}>{c.code} ×{c.n.toLocaleString("en")}</span>)}
          </div>
        )}
      </section>

      <section>
        <h3 className="disc-h">Last 90 days · daily{tracked < 90 ? ` (${tracked} ${tracked === 1 ? "day" : "days"} recorded so far)` : ""}</h3>
        <div className="dstrip">
          {last90.map((d) => {
            const x = dayMap.get(d);
            const tip = x ? `${dayLabel(d)} · ${pct((100 * x.oks) / x.total)} up · ${x.total} checks${x.p50_ms ? ` · median ${x.p50_ms} ms` : ""}${x.errors?.[0] ? ` · top error: ${x.errors[0].error} (×${x.errors[0].n})` : ""}` : `${dayLabel(d)} · no data`;
            return <span key={d} className={`dcell ${dayTone(x)}`} title={tip} />;
          })}
        </div>
        <div className="ctl-axis"><span>90 days ago</span><span>today</span></div>
        <div className="ctl-uptime">
          <span><b>{pct(uptime.d1)}</b> 24h</span><span><b>{pct(uptime.d7)}</b> 7 days</span><span><b>{pct(uptime.d30)}</b> 30 days</span><span><b>{pct(uptime.d90)}</b> 90 days</span>
        </div>
      </section>
    </div>
  );
}
