import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CVE_ID } from "@vigil/db/cve";
import { ago } from "@/lib/format";
import { cveStats, PAGE_SIZE, searchCves, watchlist, type Tab } from "@/lib/security";
import { WatchlistEditor } from "@/components/WatchlistEditor";
import { CveSearch } from "@/components/CveSearch";
import { CveFetch } from "@/components/CveFetch";

export const dynamic = "force-dynamic";

type SP = { q?: string; tab?: string; sev?: string; sort?: string; page?: string; days?: string };

const sevTone = (s?: string | null) => (s === "CRITICAL" || s === "HIGH" ? "bad" : s === "MEDIUM" ? "warn" : "");
const pctFmt = (x?: number | null) => (x == null ? "—" : x >= 0.1 ? `${(x * 100).toFixed(0)}%` : `${(x * 100).toFixed(1)}%`);
const TABS: Array<{ id: Tab; label: string; hint: string }> = [
  { id: "foryou", label: "For you", hint: "matches your watchlist · priority first" },
  { id: "exploited", label: "Exploited", hint: "CISA KEV: attacked in the wild" },
  { id: "critical", label: "Critical", hint: "CVSS 9.0+" },
  { id: "all", label: "All", hint: "everything stored" },
];

export default async function SecurityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = sp.q?.trim();
  if (q && CVE_ID.test(q)) redirect(`/security/${q.toUpperCase()}`);

  // With a search, look through everything unless a tab was picked; otherwise start on "For you".
  const tab = (TABS.some((t) => t.id === sp.tab) ? sp.tab : q ? "all" : "foryou") as Tab;
  const [{ rows, total, page }, stats, wl] = await Promise.all([
    searchCves({ q, tab, sev: sp.sev, sort: sp.sort, page: Number(sp.page) || 1, days: Number(sp.days) || undefined }),
    cveStats(),
    watchlist(),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const tabCount: Record<Tab, number> = { foryou: stats.watched, exploited: stats.kev, critical: stats.critical, all: stats.total };

  const href = (patch: Partial<SP>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, page: undefined, ...patch })) if (v) p.set(k, String(v));
    return p.size ? `/security?${p}` : "/security";
  };

  return (
    <>
      <div className="head">
        <div>
          <h1>Security · CVEs</h1>
          <p style={{ fontSize: 12 }}>
            {stats.total.toLocaleString()} CVEs · NVD {stats.nvd?.at ? ago(stats.nvd.at) : "syncing…"} · KEV {stats.kevSync?.at ? ago(stats.kevSync.at) : "syncing…"} ·
            EPSS {stats.epssSync?.at ? ago(stats.epssSync.at) : "pending"} · updates every 2h
            {stats.lastError?.message && <span className="err"> · last sync error: {stats.lastError.message}</span>}
          </p>
        </div>
        {stats.priority > 0 && (
          <Link href="/security?tab=foryou" className="pill bad" style={{ fontSize: 13, padding: "6px 12px" }}>
            {stats.priority} priority CVE{stats.priority === 1 ? "" : "s"} affect your stack
          </Link>
        )}
      </div>

      <div className="sec-layout">
        <div style={{ minWidth: 0 }}>
          <div className="tabs">
            {TABS.map((t) => (
              <Link key={t.id} href={href({ tab: t.id, sev: undefined, days: undefined })} className={`tab ${tab === t.id ? "on" : ""}`} title={t.hint}>
                {t.label} <span className="n">{tabCount[t.id].toLocaleString()}</span>
              </Link>
            ))}
          </div>

          <Suspense><CveSearch initial={q} /></Suspense>

          <div className="toolbar" style={{ marginTop: 10 }}>
            {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => (
              <Link key={s} className={`chip ${sp.sev === s ? "on" : ""}`} href={href({ sev: sp.sev === s ? undefined : s })}>{s.toLowerCase()}</Link>
            ))}
            <span className="dim">·</span>
            {[["7", "last 7d"], ["30", "last 30d"]].map(([d, l]) => (
              <Link key={d} className={`chip ${sp.days === d ? "on" : ""}`} href={href({ days: sp.days === d ? undefined : d })}>{l}</Link>
            ))}
            <span style={{ marginLeft: "auto" }} className="dim">sort</span>
            {[["", "default"], ["cvss", "CVSS"], ["epss", "EPSS"]].map(([v, l]) => (
              <Link key={l} className={`chip ${(sp.sort ?? "") === v ? "on" : ""}`} href={href({ sort: v || undefined })}>{l}</Link>
            ))}
          </div>

          <div className="dim" style={{ fontSize: 12, margin: "4px 2px 8px" }}>
            {total.toLocaleString()} result{total === 1 ? "" : "s"}{q ? ` for “${q}”` : ""} · {TABS.find((t) => t.id === tab)!.hint}
          </div>

          {rows.length === 0 ? (
            <div className="card empty">
              <h3>{stats.total ? "Nothing here" : "First sync is running"}</h3>
              {stats.total
                ? q ? "No CVE matches that search. Paste a CVE id or article in Fetch CVEs to pull it from NVD." : "No CVEs in this view yet."
                : "Downloading the last 30 days from NVD plus the CISA KEV catalog. Refresh in a few minutes."}
            </div>
          ) : (
            <div className="cve-list">
              {rows.map((c) => (
                <Link key={c.id} href={`/security/${c.id}`} className={`card cve-row ${c.priority ? "hot" : ""}`}>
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
              ))}
            </div>
          )}

          {pages > 1 && (
            <div className="toolbar" style={{ marginTop: 12, justifyContent: "center" }}>
              {page > 1 && <Link className="btn" href={href({ page: String(page - 1) })}>← Prev</Link>}
              <span className="dim">Page {page} of {pages}</span>
              {page < pages && <Link className="btn" href={href({ page: String(page + 1) })}>Next →</Link>}
            </div>
          )}
        </div>

        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <div className="card section">
            <h2>Fetch CVEs</h2>
            <CveFetch />
          </div>
          <div className="card section">
            <h2>Watchlist <span className="dim" style={{ textTransform: "none", letterSpacing: 0 }}>· your stack</span></h2>
            <WatchlistEditor items={wl} />
          </div>
          <div className="card section dim" style={{ fontSize: 12, lineHeight: 1.6 }}>
            <b style={{ color: "var(--text-2)" }}>Priority</b> = on your watchlist and (exploited in the wild, CVSS 9+, or EPSS 10%+).<br />
            Sources: NVD (details, scores, references) · CISA KEV (exploited) · FIRST EPSS (exploit odds in 30 days).
          </div>
        </div>
      </div>
    </>
  );
}
