import { NextResponse } from "next/server";
import { extractCveIds, fetchCveFromNvd } from "@vigil/db/cve";
import { db } from "@/lib/db";
import { invalidateCveCache, knownCves } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_IDS = 25;
// NVD's public limit is 5 requests / 30s; with NVD_API_KEY it's 50.
const LIVE_PER_CALL = process.env.NVD_API_KEY ? 25 : 5;

type Result = { id: string; status: "stored" | "fetched" | "not_found" | "later" | "error"; title?: string | null; description?: string; cvssScore?: number | null; cvssSeverity?: string | null; kev?: boolean; error?: string };

/** Body: { text } — CVE ids, any pasted text, or a single http(s) URL of an article/advisory to scan for CVE ids. */
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const input = typeof b.text === "string" ? b.text.trim().slice(0, 200_000) : "";
  if (!input) return NextResponse.json({ error: "Paste CVE ids, some text, or an article URL" }, { status: 400 });

  // A lone URL: download the page and scan it.
  let source: string | null = null;
  let text = input;
  if (/^https?:\/\/\S+$/i.test(input)) {
    source = input;
    try {
      const res = await fetch(input, { headers: { "user-agent": "Mozilla/5.0 (compatible; VigilCveFetch/1.0)" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return NextResponse.json({ error: `The page returned HTTP ${res.status}` }, { status: 400 });
      text = (await res.text()).slice(0, 3_000_000);
    } catch (e) {
      return NextResponse.json({ error: `Could not open that URL: ${(e as Error).message}` }, { status: 400 });
    }
  }

  const all = extractCveIds(text);
  if (!all.length) return NextResponse.json({ error: source ? "No CVE ids found on that page" : "No CVE ids found (format: CVE-2024-12345)" }, { status: 400 });
  const ids = all.slice(0, MAX_IDS);

  const have = new Map((await knownCves(ids)).map((r) => [r.id, r]));
  const results = new Map<string, Result>();
  let live = 0;
  for (const id of ids) {
    const k = have.get(id);
    if (k?.nvdFetched) { results.set(id, { ...k, status: "stored" }); continue; }
    if (live >= LIVE_PER_CALL) { results.set(id, { ...(k ?? {}), id, status: k ? "stored" : "later" }); continue; }
    live++;
    try {
      const ok = await fetchCveFromNvd(db(), id);
      results.set(id, { id, status: ok ? "fetched" : "not_found" });
    } catch (e) {
      results.set(id, { ...(k ?? {}), id, status: k ? "stored" : "error", error: (e as Error).message });
    }
  }
  // fill details for the ones just fetched
  const fresh = new Map((await knownCves(ids)).map((r) => [r.id, r]));
  const out = ids.map((id) => ({ ...fresh.get(id), ...results.get(id)! })); // status from results, details from DB
  if (live) invalidateCveCache();

  return NextResponse.json({
    source,
    found: all.length,
    truncated: all.length > MAX_IDS,
    later: out.filter((r) => r.status === "later").length,
    results: out,
  });
}
