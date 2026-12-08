import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CVE_ID } from "@vigil/db/cve";
import { ago } from "@/lib/format";
import { countCves, cveStats, parseFilters, searchCves, watchlist, type Tab } from "@/lib/security";
import { WatchlistEditor } from "@/components/WatchlistEditor";
import { CveFetch } from "@/components/CveFetch";
import { CveBrowser } from "@/components/CveBrowser";

export const dynamic = "force-dynamic";

type SP = { q?: string; tab?: string; sev?: string; sort?: string; days?: string };

/*
 * Only the first 15 rows are rendered here. Everything after that (scrolling, tabs, filters, search)
 * is handled by <CveBrowser> through /api/cve/list, so the page never re-renders as a whole.
 * Counts/stats come from a stale-while-revalidate cache, so they never block the page after the first hit.
 */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  if (sp.q && CVE_ID.test(sp.q.trim())) redirect(`/security/${sp.q.trim().toUpperCase()}`);
  const f = parseFilters(sp);

  const [first, total, stats] = await Promise.all([searchCves(f), countCves(f), cveStats()]);
  const tabCounts: Record<Tab, number> = { foryou: stats.watched, exploited: stats.kev, critical: stats.critical, all: stats.total };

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
          <CveBrowser
            initialFilters={{ q: f.q ?? "", tab: f.tab!, sev: f.sev ?? "", sort: f.sort ?? "", days: f.days ? String(f.days) : "" }}
            initial={{ ...first, total }}
            tabCounts={tabCounts}
            hasData={stats.total > 0}
          />
        </div>

        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <div className="card section">
            <h2>Fetch CVEs</h2>
            <CveFetch />
          </div>
          <div className="card section">
            <h2>Watchlist <span className="dim" style={{ textTransform: "none", letterSpacing: 0 }}>· your stack</span></h2>
            <Suspense fallback={<div className="dim" style={{ fontSize: 12 }}>Loading watchlist…</div>}>
              <Watchlist />
            </Suspense>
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

async function Watchlist() {
  return <WatchlistEditor items={await watchlist()} />;
}
