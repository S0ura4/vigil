"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cveDataChanged } from "./CveBrowser";

type Row = { id: string; status: string; title?: string | null; description?: string; cvssScore?: number | null; cvssSeverity?: string | null; kev?: boolean; error?: string };
type Resp = { source: string | null; found: number; truncated: boolean; later: number; results: Row[]; error?: string };

const STATUS: Record<string, { label: string; tone: string }> = {
  stored: { label: "already had it", tone: "" },
  fetched: { label: "fetched now", tone: "ok" },
  not_found: { label: "not in NVD", tone: "warn" },
  later: { label: "queued, retry in 30s", tone: "warn" },
  error: { label: "failed", tone: "bad" },
};
const tone = (s?: string | null) => (s === "CRITICAL" || s === "HIGH" ? "bad" : s === "MEDIUM" ? "warn" : "");

/** Paste CVE ids, any text, or an article URL. Pulls out every CVE id and fetches the ones we don't have. */
export function CveFetch() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Resp | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    setRes(null);
    const r = await fetch("/api/cve/fetch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    const j = (await r.json().catch(() => ({}))) as Resp;
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? `HTTP ${r.status}`);
    setRes(j);
    cveDataChanged();
    router.refresh();
  }

  return (
    <div>
      <textarea
        className="textarea"
        rows={3}
        style={{ minHeight: 70, resize: "vertical" }}
        placeholder={"Paste CVE ids, an advisory / news text, or an article URL:\nhttps://thehackernews.com/…\nCVE-2024-3094, CVE-2025-1234"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) go(); }}
      />
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
        <button className="btn primary" disabled={busy || !text.trim()} onClick={go}>{busy ? "Fetching…" : "Fetch CVEs"}</button>
        <span className="dim" style={{ fontSize: 12 }}>Ctrl+Enter · up to 25 ids · 5 live lookups per call without an NVD key</span>
      </div>
      {err && <div className="err" style={{ marginTop: 8 }}>{err}</div>}
      {res && (
        <div style={{ marginTop: 12 }}>
          <div className="dim" style={{ fontSize: 12, marginBottom: 6 }}>
            Found {res.found} CVE id{res.found === 1 ? "" : "s"}{res.source ? " on that page" : ""}{res.truncated ? " (showing the first 25)" : ""}
            {res.later ? `. ${res.later} queued: click Fetch again in ~30s for the rest.` : "."}
          </div>
          <div className="fetch-list">
            {res.results.map((r) => (
              <Link key={r.id} href={`/security/${r.id}`} className="fetch-row">
                <span className="mono" style={{ fontWeight: 600 }}>{r.id}</span>
                {r.cvssScore != null && <span className={`pill ${tone(r.cvssSeverity)}`}>{r.cvssScore.toFixed(1)}</span>}
                {r.kev && <span className="pill bad">KEV</span>}
                <span className={`pill ${STATUS[r.status]?.tone ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span>
                <span className="fetch-desc">{r.title || r.description || r.error || ""}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
