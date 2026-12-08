import Link from "next/link";
import { notFound } from "next/navigation";
import { CVE_ID, fetchCveFromNvd } from "@vigil/db/cve";
import { db } from "@/lib/db";
import { getCve, invalidateCveCache } from "@/lib/security";
import { ago } from "@/lib/format";

export const dynamic = "force-dynamic";

const sevTone = (s?: string | null) => (s === "CRITICAL" || s === "HIGH" ? "bad" : s === "MEDIUM" ? "warn" : "");
const pctFmt = (x?: number | null) => (x == null ? "—" : x >= 0.1 ? `${(x * 100).toFixed(0)}%` : `${(x * 100).toFixed(2)}%`);
const d = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric" }) : "—");

// Group NVD reference tags into what you actually look for when triaging.
const GROUPS: Array<{ name: string; test: (tags: string[], url: string) => boolean }> = [
  { name: "Patches & fixes", test: (t, u) => t.includes("Patch") || /\/commit\/|\/pull\/|security\/advisories|releases\/tag/i.test(u) },
  { name: "Vendor advisories", test: (t) => t.includes("Vendor Advisory") || t.includes("Release Notes") },
  { name: "Exploits & proof of concept", test: (t, u) => t.includes("Exploit") || /exploit-db|packetstorm|\/poc/i.test(u) },
  { name: "Mitigations", test: (t) => t.includes("Mitigation") },
  { name: "Third-party analysis", test: (t) => t.includes("Third Party Advisory") || t.includes("Technical Description") || t.includes("US Government Resource") },
  { name: "Issue tracking", test: (t) => t.includes("Issue Tracking") || t.includes("Mailing List") },
];

export default async function CvePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = decodeURIComponent(raw).toUpperCase();
  if (!CVE_ID.test(id)) notFound();

  let c = await getCve(id);
  let fetchError: string | null = null;
  // Not stored yet, or only known from KEV: pull the full record from NVD now.
  if (!c || !c.nvdFetched) {
    try { if (await fetchCveFromNvd(db(), id)) invalidateCveCache(); } catch (e) { fetchError = (e as Error).message; }
    c = await getCve(id);
  }
  if (!c) {
    return (
      <div className="empty card">
        <h3>{id} not found</h3>
        {fetchError ? `NVD lookup failed: ${fetchError}` : "NVD has no record for this id (it may be reserved or rejected)."}
        <div style={{ marginTop: 12 }}><a className="btn" href={`https://www.cve.org/CVERecord?id=${id}`} target="_blank" rel="noreferrer">Check cve.org ↗</a></div>
      </div>
    );
  }

  const refs = c.references ?? [];
  const used = new Set<string>();
  const grouped = GROUPS.map((g) => {
    const items = refs.filter((r) => !used.has(r.url) && g.test(r.tags ?? [], r.url));
    items.forEach((r) => used.add(r.url));
    return { ...g, items };
  }).filter((g) => g.items.length);
  const other = refs.filter((r) => !used.has(r.url));

  const resources: Array<[string, string]> = [
    ["NVD", `https://nvd.nist.gov/vuln/detail/${c.id}`],
    ["CVE.org", `https://www.cve.org/CVERecord?id=${c.id}`],
    ["OSV", `https://osv.dev/vulnerability/${c.id}`],
    ["GitHub Advisories", `https://github.com/advisories?query=${c.id}`],
    ["Exploit-DB", `https://www.exploit-db.com/search?cve=${c.id.replace(/^CVE-/, "")}`],
    ["EPSS", `https://api.first.org/data/v1/epss?cve=${c.id}`],
    ...(c.kev ? [["CISA KEV", `https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext=${c.id}`] as [string, string]] : []),
    ...c.cwes.map((w) => [w, `https://cwe.mitre.org/data/definitions/${w.replace("CWE-", "")}.html`] as [string, string]),
  ];

  return (
    <>
      <div className="head">
        <div>
          <p style={{ margin: "0 0 6px" }}><Link href="/security" style={{ color: "var(--text-3)" }}>← Security</Link></p>
          <h1 className="mono" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {c.id}
            {c.priority && <span className="pill bad">priority</span>}
            {c.kev && <span className="pill bad">exploited in the wild</span>}
            {c.watched && <span className="pill info">watched: {c.matchedTerms.join(", ")}</span>}
          </h1>
          {c.title && <p style={{ fontSize: 15, color: "var(--text)" }}>{c.title}</p>}
          <p className="dim" style={{ fontSize: 12 }}>
            Published {d(c.published)} · modified {d(c.lastModified)} · {c.vulnStatus ?? "status unknown"} · stored {ago(c.updatedAt)}
            {fetchError && <span className="err"> · NVD refresh failed: {fetchError}</span>}
          </p>
        </div>
      </div>

      <div className="kpis">
        <div className="card kpi"><div className="label">CVSS {c.cvssVersion ?? ""}</div><div className={`value ${sevTone(c.cvssSeverity)}`}>{c.cvssScore?.toFixed(1) ?? "—"}</div><div className="sub">{c.cvssSeverity?.toLowerCase() ?? "not scored yet"}</div></div>
        <div className="card kpi"><div className="label">EPSS (30-day exploit odds)</div><div className={`value ${(c.epss ?? 0) >= 0.1 ? "bad" : ""}`}>{pctFmt(c.epss)}</div><div className="sub">{c.epssPercentile != null ? `higher than ${(c.epssPercentile * 100).toFixed(0)}% of CVEs` : "no score yet"}</div></div>
        <div className="card kpi"><div className="label">Known exploited</div><div className={`value ${c.kev ? "bad" : "ok"}`} style={{ fontSize: 20 }}>{c.kev ? "YES" : "No"}</div><div className="sub">{c.kev ? `added ${d(c.kevAdded)} · due ${d(c.kevDue)}` : "not in CISA KEV"}</div></div>
        <div className="card kpi"><div className="label">Ransomware use</div><div className="value" style={{ fontSize: 20 }}>{c.kevRansomware ?? "—"}</div><div className="sub">per CISA</div></div>
        <div className="card kpi"><div className="label">Weakness</div><div className="value" style={{ fontSize: 18 }}>{c.cwes[0] ?? "—"}</div><div className="sub">{c.cwes.slice(1).join(", ") || " "}</div></div>
      </div>

      <div className="split">
        <div className="card section">
          <h2>Description</h2>
          <div style={{ lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{c.description || "No description yet."}</div>
          {c.kevAction && (<><h2 style={{ marginTop: 18 }}>Required action (CISA)</h2><div style={{ lineHeight: 1.6 }}>{c.kevAction}</div></>)}
          {c.cvssVector && (<><h2 style={{ marginTop: 18 }}>CVSS vector</h2><code className="mono wrap" style={{ fontSize: 12 }}>{c.cvssVector}</code></>)}

          {grouped.map((g) => (
            <div key={g.name} style={{ marginTop: 18 }}>
              <h2>{g.name} <span className="dim">({g.items.length})</span></h2>
              <ul className="refs">
                {g.items.map((r) => (
                  <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer">{r.url}</a>{r.tags?.length ? <span className="dim"> · {r.tags.join(", ")}</span> : null}</li>
                ))}
              </ul>
            </div>
          ))}
          {other.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h2>Other references <span className="dim">({other.length})</span></h2>
              <ul className="refs">{other.map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer">{r.url}</a></li>)}</ul>
            </div>
          )}
          {!refs.length && <div className="dim" style={{ marginTop: 18 }}>No references yet{c.nvdFetched ? "" : " (only CISA KEV data so far)"}.</div>}
        </div>

        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <div className="card section">
            <h2>Look it up</h2>
            <div className="tags">{resources.map(([n, u]) => <a key={n} className="chip" href={u} target="_blank" rel="noreferrer">{n} ↗</a>)}</div>
          </div>
          <div className="card section">
            <h2>Affected products ({c.affected.length})</h2>
            {c.affected.length ? (
              <div className="tags">{c.affected.slice(0, 60).map((a) => <Link key={a} className="chip" href={`/security?q=${encodeURIComponent(a.split(" ").slice(-1)[0])}`}>{a}</Link>)}</div>
            ) : <span className="dim">Not analysed yet</span>}
          </div>
        </div>
      </div>
    </>
  );
}
