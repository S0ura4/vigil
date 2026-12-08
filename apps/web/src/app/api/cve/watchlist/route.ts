import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { cveWatchlist } from "@vigil/db";
import { applyWatchTermAdded, applyWatchTermRemoved } from "@vigil/db/cve";
import { db } from "@/lib/db";
import { invalidateCveCache, watchlist } from "@/lib/security";

export const dynamic = "force-dynamic";

const clean = (s: unknown) => (typeof s === "string" ? s.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60) : "");

export async function GET() {
  return NextResponse.json(await watchlist());
}

/** Body: { term } or { terms: [] }. Tags matching CVEs for just the new term(s). */
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const terms: string[] = (Array.isArray(b.terms) ? b.terms : [b.term]).map(clean).filter((t: string) => t.length >= 2);
  if (!terms.length) return NextResponse.json({ error: "Give a term of at least 2 characters" }, { status: 400 });
  await db().insert(cveWatchlist).values(terms.map((term) => ({ term }))).onConflictDoNothing();
  for (const t of terms) await applyWatchTermAdded(db(), t);
  invalidateCveCache();
  return NextResponse.json({ added: terms }, { status: 201 });
}

export async function DELETE(req: Request) {
  const term = clean(new URL(req.url).searchParams.get("term"));
  if (!term) return NextResponse.json({ error: "term required" }, { status: 400 });
  await db().delete(cveWatchlist).where(eq(cveWatchlist.term, term));
  await applyWatchTermRemoved(db(), term);
  invalidateCveCache();
  return new NextResponse(null, { status: 204 });
}
