import type { Bucket } from "@/lib/queries";

/** 90 segments × 16 min. Grey = no data, green = all ok, amber = some failures, red = mostly failing. */
export function UptimeBar({ buckets }: { buckets: Bucket[] }) {
  const n = buckets.length;
  return (
    <div>
      <div className="bar">
        {buckets.map((b, i) => {
          const cls = b.total === 0 ? "" : b.oks === b.total ? "ok" : b.oks / b.total >= 0.5 ? "warn" : "bad";
          const minsAgo = (n - 1 - i) * 16;
          const title = b.total === 0
            ? `${minsAgo}m ago · no data`
            : `${minsAgo}m ago · ${b.oks}/${b.total} ok${b.lat !== null ? ` · ${b.lat} ms avg` : ""}`;
          return <i key={i} className={cls} title={title} />;
        })}
      </div>
      <div className="bar-legend"><span>24h ago</span><span>now</span></div>
    </div>
  );
}

export function Sparkline({ values, width = 120, height = 28, color = "#9aa3af" }: { values: Array<number | null>; width?: number; height?: number; color?: string }) {
  const pts = values.map((v, i) => [i, v] as const).filter(([, v]) => v !== null) as Array<[number, number]>;
  if (pts.length < 2) return <svg width={width} height={height} className="spark" />;
  const max = Math.max(...pts.map(([, v]) => v));
  const min = Math.min(...pts.map(([, v]) => v));
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * width;
  const y = (v: number) => height - 2 - ((v - min) / span) * (height - 4);
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} className="spark" aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Response-time chart: p95 band + p50 line, with red ticks where checks failed. */
export function LatencyChart({ series, height = 220, width = 800 }: { series: Array<{ t: string; p50: number; p95: number; total: number; oks: number }>; height?: number; width?: number }) {
  const W = width, H = height, pad = { l: 44, r: 12, t: 10, b: 24 };
  if (series.length < 2) return <div className="empty" style={{ padding: 40 }}>Not enough data yet — checks are coming in.</div>;
  const t0 = new Date(series[0].t).getTime();
  const t1 = new Date(series[series.length - 1].t).getTime();
  const max = Math.max(...series.map((s) => s.p95)) * 1.1 || 1;
  const x = (t: string) => pad.l + ((new Date(t).getTime() - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const line = (k: "p50" | "p95") => series.map((s, i) => `${i ? "L" : "M"}${x(s.t).toFixed(1)},${y(s[k]).toFixed(1)}`).join(" ");
  const band = `${line("p95")} L${x(series[series.length - 1].t)},${y(0)} L${x(series[0].t)},${y(0)} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Response time, last 24 hours">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="#1f242c" />
          <text x={pad.l - 8} y={y(v) + 4} fill="#5f6875" fontSize="11" textAnchor="end" fontFamily="var(--mono)">{v}</text>
        </g>
      ))}
      <path d={band} fill="#9aa3af14" />
      <path d={line("p95")} fill="none" stroke="#5f6875" strokeWidth="1" strokeDasharray="3 3" />
      <path d={line("p50")} fill="none" stroke="#e6e9ee" strokeWidth="1.6" />
      {series.filter((s) => s.oks < s.total).map((s) => (
        <rect key={s.t} x={x(s.t) - 1.5} y={H - pad.b + 4} width="3" height="8" fill="#ef4444" rx="1">
          <title>{`${s.total - s.oks} failed checks`}</title>
        </rect>
      ))}
      <text x={pad.l} y={H - 4} fill="#5f6875" fontSize="11">24h ago</text>
      <text x={W - pad.r} y={H - 4} fill="#5f6875" fontSize="11" textAnchor="end">now</text>
      <text x={W - pad.r} y={pad.t + 10} fill="#9aa3af" fontSize="11" textAnchor="end">— p50   - - p95 (ms)</text>
    </svg>
  );
}
