import { NextResponse, type NextRequest } from "next/server";
import { countCves, PAGE_SIZE, parseFilters, searchCves } from "@/lib/security";

/** GET /api/cve/list?q&tab&sev&sort&days&offset&limit[&count=1]  → { rows, hasMore, nextOffset, total? } */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const f = parseFilters(p);
  const offset = Number(p.get("offset")) || 0;
  const limit = Number(p.get("limit")) || PAGE_SIZE;
  const [page, total] = await Promise.all([
    searchCves(f, offset, limit),
    p.get("count") === "1" ? countCves(f) : Promise.resolve(undefined),
  ]);
  return NextResponse.json({ ...page, total }, { headers: { "cache-control": "private, no-store" } });
}
