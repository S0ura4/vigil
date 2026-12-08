"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CveListRow, Tab } from "@/lib/security";

/*
 * The CVE list, client-side:
 *  - first 15 rows arrive with the page (server-rendered), more load as you scroll (15 at a time)
 *  - tabs / chips / search change state + the URL in place: no full page re-render, no 100 KB round-trip
 *  - every view is cached (memory + sessionStorage): going back to a tab or search shows it instantly,
 *    then quietly re-checks the first page in the background (stale-while-revalidate)
 *  - typing is debounced (250 ms) and old requests are aborted, so results never arrive out of order
 */

export type Filters = { q: string; tab: Tab; sev: string; sort: string; days: string };
type View = { rows: CveListRow[]; hasMore: boolean; nextOffset: number; total?: number; at: number };

const TABS: Array<{ id: Tab; label: string; hint: string }> = [
  { id: "foryou", label: "For you", hint: "matches your watchlist · priority first" },
  { id: "exploited", label: "Exploited", hint: "CISA KEV: attacked in the wild" },
  { id: "critical", label: "Critical", hint: "CVSS 9.0+" },
  { id: "all", label: "All", hint: "everything stored" },
];
const STALE_MS = 30_000;
const SS_KEY = "vigil:cve-views";
const CHANGED = "vigil:cve-changed";

const sevTone = (s?: string | null) => (s === "CRITICAL" || s === "HIGH" ? "bad" : s === "MEDIUM" ? "warn" : "");
const pctFmt = (x?: number | null) => (x == null ? "—" : x >= 0.1 ? `${(x * 100).toFixed(0)}%` : `${(x * 100).toFixed(1)}%`);

function toParams(f: Filters) {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.tab !== (f.q.trim() ? "all" : "foryou")) p.set("tab", f.tab);
  if (f.sev) p.set("sev", f.sev);
  if (f.sort) p.set("sort", f.sort);
  if (f.days) p.set("days", f.days);
  return p;
}
const keyOf = (f: Filters) => toParams({ ...f, q: f.q.trim().toLowerCase() }).toString() || "default";

// ---- view cache shared across mounts; survives reloads in this tab via sessionStorage
const views = new Map<string, View>();
let loaded = false;
function loadViews() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try { for (const [k, v] of JSON.parse(sessionStorage.getItem(SS_KEY) ?? "[]") as Array<[string, View]>) views.set(k, v); } catch {}
}
function saveViews() {
  try {
    // keep the 20 most recent views, first page + whatever was scrolled, capped at 60 rows each
    const recent = [...views.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, 20)
      .map(([k, v]) => [k, { ...v, rows: v.rows.slice(0, 60), hasMore: v.hasMore || v.rows.length > 60, nextOffset: Math.min(v.nextOffset, 60) }]);
    sessionStorage.setItem(SS_KEY, JSON.stringify(recent));
  } catch {}
}
/** Watchlist edits / fetches call this so every cached view is re-checked. */
export function cveDataChanged() {
  views.clear();
  try { sessionStorage.removeItem(SS_KEY); } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

async function fetchSlice(f: Filters, offset: number, withCount: boolean, signal?: AbortSignal) {
  const p = toParams(f);
  if (!p.has("tab")) p.set("tab", f.tab);
  p.set("offset", String(offset));
  if (withCount) p.set("count", "1");
  const r = await fetch(`/api/cve/list?${p}`, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as { rows: CveListRow[]; hasMore: boolean; nextOffset: number; total?: number };
}

export function CveBrowser({ initialFilters, initial, tabCounts, hasData }: {
  initialFilters: Filters; initial: Omit<View, "at">; tabCounts: Record<Tab, number>; hasData: boolean;
}) {
  const [f, setF] = useState<Filters>(initialFilters);
  const [view, setView] = useState<View>({ ...initial, at: Date.now() });
  const [loading, setLoading] = useState(false);   // first page of a new view
  const [refreshing, setRefreshing] = useState(false); // background re-check of a cached view
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qInput, setQInput] = useState(initialFilters.q);
  const ctrl = useRef<AbortController | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null); // the scrolling CVE list (desktop); plain block on phones
  const fRef = useRef(f);
  fRef.current = f;

  // seed the cache with what the server rendered
  useEffect(() => {
    loadViews();
    views.set(keyOf(initialFilters), { ...initial, at: Date.now() });
    saveViews();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Show a view: cached instantly if we have it, then revalidate the first page if it's stale. */
  const show = useCallback(async (next: Filters, force = false) => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setError(null);
    window.history.replaceState(null, "", `/security${toParams(next).size ? `?${toParams(next)}` : ""}`);
    pane.current?.scrollTo({ top: 0 });

    const k = keyOf(next);
    const hit = views.get(k);
    if (hit && !force) {
      setView(hit);
      if (Date.now() - hit.at < STALE_MS) return;
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const page = await fetchSlice(next, 0, true, c.signal);
      // Keep rows already scrolled past if the first page is unchanged; otherwise reset to the fresh page.
      const same = hit && hit.rows.slice(0, page.rows.length).every((r, i) => r.id === page.rows[i]?.id);
      const v: View = same && hit ? { ...hit, total: page.total, at: Date.now() } : { ...page, at: Date.now() };
      views.set(k, v);
      saveViews();
      if (keyOf(fRef.current) === k) setView(v);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("Couldn't load CVEs. Check your connection and try again.");
    } finally {
      if (ctrl.current === c) { setLoading(false); setRefreshing(false); }
    }
  }, []);

  const update = (patch: Partial<Filters>) => {
    const next = { ...fRef.current, ...patch };
    setF(next);
    show(next);
  };

  // debounced search-as-you-type
  useEffect(() => {
    if (qInput === f.q) return;
    const t = setTimeout(() => {
      const q = qInput;
      // a fresh search looks everywhere, unless you're already on a specific tab
      update({ q, tab: q.trim() && fRef.current.tab === "foryou" && !fRef.current.q ? "all" : fRef.current.tab });
    }, 250);
    return () => clearTimeout(t);
  }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  // load the next 15 when the sentinel scrolls into view
  const loadMore = useCallback(async () => {
    const cur = fRef.current;
    const k = keyOf(cur);
    const v = views.get(k) ?? view;
    if (!v.hasMore || more) return;
    setMore(true);
    try {
      const page = await fetchSlice(cur, v.nextOffset, false);
      if (keyOf(fRef.current) !== k) return;
      const seen = new Set(v.rows.map((r) => r.id));
      const merged: View = { ...v, rows: [...v.rows, ...page.rows.filter((r) => !seen.has(r.id))], hasMore: page.hasMore, nextOffset: page.nextOffset, at: v.at };
      views.set(k, merged);
      saveViews();
      setView(merged);
    } catch {
      setError("Couldn't load more. Scroll again to retry.");
    } finally {
      setMore(false);
    }
  }, [more, view]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    // On desktop the list scrolls inside its own pane, so watch that pane; on phones the page scrolls.
    const p = pane.current;
    const root = p && /(auto|scroll)/.test(getComputedStyle(p).overflowY) ? p : null;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && loadMore(), { root, rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  // watchlist edit / fetch elsewhere on the page → re-check the current view
  useEffect(() => {
    const on = () => show(fRef.current, true);
    window.addEventListener(CHANGED, on);
    return () => window.removeEventListener(CHANGED, on);
  }, [show]);

  const total = view.total;
  const tabHint = TABS.find((t) => t.id === f.tab)!.hint;

  return (
    <>
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`tab ${f.tab === t.id ? "on" : ""}`} title={t.hint}
            onClick={() => update({ tab: t.id, sev: "", days: "" })}>
            {t.label} <span className="n">{tabCounts[t.id].toLocaleString()}</span>
          </button>
        ))}
      </div>

      <div className="search-box">
        <input className="input" value={qInput} autoFocus
          placeholder="Search: CVE id, product, vendor, CWE or words (e.g. wordpress, nginx, CWE-79, remote code)"
          onChange={(e) => setQInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && /^cve-\d{4}-\d{4,}$/i.test(qInput.trim())) window.location.href = `/security/${qInput.trim().toUpperCase()}`;
            if (e.key === "Escape") setQInput("");
          }} />
        {(loading || refreshing) && <span className="search-spin">{loading ? "searching…" : "updating…"}</span>}
      </div>

      <div className="toolbar" style={{ marginTop: 10 }}>
        {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => (
          <button key={s} type="button" className={`chip ${f.sev === s ? "on" : ""}`} onClick={() => update({ sev: f.sev === s ? "" : s })}>{s.toLowerCase()}</button>
        ))}
        <span className="dim">·</span>
        {[["7", "last 7d"], ["30", "last 30d"]].map(([d, l]) => (
          <button key={d} type="button" className={`chip ${f.days === d ? "on" : ""}`} onClick={() => update({ days: f.days === d ? "" : d })}>{l}</button>
        ))}
        <span style={{ marginLeft: "auto" }} className="dim">sort</span>
        {[["", "default"], ["cvss", "CVSS"], ["epss", "EPSS"]].map(([v, l]) => (
          <button key={l} type="button" className={`chip ${f.sort === v ? "on" : ""}`} onClick={() => update({ sort: v })}>{l}</button>
        ))}
      </div>

      <div className="dim" style={{ fontSize: 12, margin: "4px 2px 8px" }}>
        {total != null ? `${total.toLocaleString()} result${total === 1 ? "" : "s"}` : "…"}
        {f.q.trim() ? ` for “${f.q.trim()}”` : ""} · {tabHint}
        {total != null && view.rows.length < total ? ` · showing ${view.rows.length}` : ""}
      </div>

      <div className="scroll-pane cve-scroll" ref={pane}>
      {error && <div className="err" style={{ margin: "0 2px 8px" }}>{error}</div>}

      {loading && !view.rows.length ? (
        <SkeletonRows />
      ) : view.rows.length === 0 ? (
        <div className="card empty">
          <h3>{hasData ? "Nothing here" : "First sync is running"}</h3>
          {hasData
            ? f.q ? "No CVE matches that search. Paste a CVE id or article in Fetch CVEs to pull it from NVD." : "No CVEs in this view yet."
            : "Downloading the last 30 days from NVD plus the CISA KEV catalog. Refresh in a few minutes."}
        </div>
      ) : (
        <div className={`cve-list ${loading ? "is-loading" : ""}`}>
          {view.rows.map((c) => <CveRow key={c.id} c={c} />)}
        </div>
      )}

      <div ref={sentinel} style={{ height: 1 }} />
      {view.hasMore && (
        <div className="toolbar" style={{ marginTop: 12, justifyContent: "center" }}>
          <button className="btn" disabled={more} onClick={loadMore}>{more ? "Loading…" : "Load more"}</button>
        </div>
      )}
      </div>
    </>
  );
}

function CveRow({ c }: { c: CveListRow }) {
  return (
    <Link href={`/security/${c.id}`} prefetch={false} className={`card cve-row ${c.priority ? "hot" : ""}`}>
      <div className="cve-score">
        <span className={`score ${sevTone(c.cvssSeverity)}`}>{c.cvssScore != null ? c.cvssScore.toFixed(1) : "–"}</span>
        <span className="dim" style={{ fontSize: 10 }}>{c.cvssSeverity?.toLowerCase() ?? "unscored"}</span>
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="cve-top">
          <span className="mono" style={{ fontWeight: 650 }}>{c.id}</span>
          {c.priority && <span className="pill bad">priority</span>}
          {c.kev && <span className="pill bad">exploited</span>}
          {c.watchTerms?.map((t) => <span key={t} className="pill info">{t}</span>)}
          <span className="dim mono" style={{ marginLeft: "auto", fontSize: 12 }}>
            EPSS {pctFmt(c.epss)} · {c.published ? new Date(c.published).toLocaleDateString("en-GB") : "—"}
          </span>
        </div>
        {c.title && <div className="cve-title">{c.title}</div>}
        <div className="clamp2 cve-desc">{c.description || "No description yet."}</div>
        {c.affected?.length ? <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>{c.affected.join(" · ")}</div> : null}
      </div>
    </Link>
  );
}

export function SkeletonRows({ n = 6 }: { n?: number }) {
  return (
    <div className="cve-list">
      {Array.from({ length: n }, (_, i) => <div key={i} className="card cve-row skel" />)}
    </div>
  );
}
