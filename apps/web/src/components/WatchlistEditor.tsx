"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cveDataChanged } from "./CveBrowser";

/** Watchlist of products / keywords. CVEs mentioning these words get the "Watched" badge; with KEV / CVSS≥9 / EPSS≥10% they are "Priority". */
export function WatchlistEditor({ items }: { items: { term: string; n: number }[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function add() {
    const terms = text.split(",").map((t) => t.trim()).filter(Boolean);
    if (!terms.length) return;
    setBusy(true);
    setErr(null);
    const res = await fetch("/api/cve/watchlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ terms }) });
    setBusy(false);
    if (!res.ok) return setErr((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
    setText("");
    cveDataChanged();
    router.refresh();
  }
  async function remove(term: string) {
    await fetch(`/api/cve/watchlist?term=${encodeURIComponent(term)}`, { method: "DELETE" });
    cveDataChanged();
    router.refresh();
  }

  return (
    <div>
      <div className="tags" style={{ marginBottom: 10 }}>
        {items.map((w) => (
          <span key={w.term} className="chip">
            <a href={`/security?q=${encodeURIComponent(w.term)}`}>{w.term}</a> <span className="n">{w.n}</span>
            <button className="x" title={`Remove ${w.term}`} onClick={() => remove(w.term)}>×</button>
          </span>
        ))}
        {!items.length && <span className="dim">Empty: add the products you run.</span>}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="input" style={{ height: 32 }} placeholder="e.g. laravel, strapi, mariadb" value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="btn" disabled={busy || !text.trim()} onClick={add}>Add</button>
      </div>
      {err && <div className="err" style={{ marginTop: 6 }}>{err}</div>}
    </div>
  );
}
