import type { CSSProperties, ReactNode } from "react";

/*
 * Skeleton kit. Every piece reuses the real page classes (head, kpis, kpi, grid, mon, split, section, table,
 * cve-row...), so a page's loading.tsx has the same boxes, sizes and breakpoints as the page itself and
 * nothing jumps when the real content streams in.
 */

/** One shimmering block. Width/height accept px numbers or CSS strings. */
export function Sk({ w = "100%", h = 12, r = 6, style, className = "" }: { w?: number | string; h?: number | string; r?: number; style?: CSSProperties; className?: string }) {
  return <span className={`sk ${className}`} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden />;
}

/** Page wrapper: hides the skeleton from screen readers and announces loading once. */
export function SkPage({ children, label = "Loading" }: { children: ReactNode; label?: string }) {
  return <div className="sk-page" aria-busy="true" aria-label={label}>{children}</div>;
}

/** Matches <div className="head"> with h1 + subtitle, optionally a right-side control. */
export function SkHead({ title = 180, sub = 300, right }: { title?: number; sub?: number; right?: ReactNode }) {
  return (
    <div className="head">
      <div style={{ display: "grid", gap: 10 }}>
        <Sk w={title} h={24} />
        {sub > 0 && <Sk w={`min(${sub}px, 70vw)`} h={12} />}
      </div>
      {right}
    </div>
  );
}

/** Matches the KPI strip (label / big value / sub line per card). */
export function SkKpis({ n = 5, sub = true }: { n?: number; sub?: boolean }) {
  return (
    <div className="kpis">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card kpi" style={{ display: "grid", gap: 9 }}>
          <Sk w="45%" h={10} />
          <Sk w="60%" h={26} />
          {sub && <Sk w="70%" h={10} />}
        </div>
      ))}
    </div>
  );
}

/** A row of pill/chip placeholders (filters, tags, upstream chips). */
export function SkChips({ widths, h = 28, className = "toolbar" }: { widths: number[]; h?: number; className?: string }) {
  return <div className={className}>{widths.map((w, i) => <Sk key={i} w={w} h={h} r={999} />)}</div>;
}

/** Matches a <table className="table"> inside a card: header row + body rows. */
export function SkTable({ cols, rows = 8 }: { cols: Array<number | string>; rows?: number }) {
  return (
    <div className="card">
      <table className="table">
        <thead><tr>{cols.map((_, i) => <th key={i}><Sk w={i === 0 ? 70 : 50} h={10} /></th>)}</tr></thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>{cols.map((w, c) => <td key={c}><Sk w={typeof w === "number" ? Math.max(24, w - ((r * 7 + c * 13) % 30)) : w} h={12} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A section card with an h2 and some lines. */
export function SkSection({ title = 120, lines = 4, children, style }: { title?: number; lines?: number; children?: ReactNode; style?: CSSProperties }) {
  return (
    <div className="card section" style={style}>
      <Sk w={title} h={11} style={{ marginBottom: 16 }} />
      {children ?? (
        <div style={{ display: "grid", gap: 10 }}>
          {Array.from({ length: lines }, (_, i) => <Sk key={i} w={`${92 - ((i * 17) % 35)}%`} h={12} />)}
        </div>
      )}
    </div>
  );
}

/** Matches a form field (label + input). */
export function SkField({ label = 70, h = 34 }: { label?: number; h?: number }) {
  return <div className="field"><Sk w={label} h={10} /><Sk h={h} r={12} /></div>;
}
