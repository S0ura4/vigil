import { getSql } from "@vigil/db";
import { cleanReport, verdict } from "@vigil/db/checkup";
import { adminOnly, isId, iso } from "@/lib/agents";

/*
 * Server view of one site, admins only (logs can hold visitors' IP addresses and paths).
 * GET  -> link + newest report + list of kept ones; ?report=ID for one of those
 * POST -> ask the server for a checkup now (it picks it up within ~15 s)
 */
type Ctx = { params: Promise<{ id: string }> };
type Row = { id: string; kind: string; at: string; status: string | null; category: string | null; latency_ms: number | null; data: unknown };

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: Ctx) {
  const { no } = await adminOnly(req);
  if (no) return no;
  const { id } = await params;
  if (!isId(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const want = new URL(req.url).searchParams.get("report");
  const q = getSql();
  const [[link], rows] = await Promise.all([
    q<Array<{ id: string; name: string; last_seen_at: string | null; waiting: boolean }>>`
      SELECT a.id, a.name, a.last_seen_at, coalesce(l.checkup_at > now() - interval '10 minutes', false) AS waiting
      FROM agent_links l JOIN agents a ON a.id = l.agent_id WHERE l.monitor_id = ${id}`,
    q<Row[]>`SELECT id, kind, at, status, category, latency_ms, data FROM agent_reports WHERE monitor_id = ${id} ORDER BY at DESC LIMIT 30`,
  ]);
  const all = rows.map((r) => {
    const data = cleanReport(r.data);
    const outside = { status: r.status, category: r.category, latencyMs: r.latency_ms };
    return { id: String(r.id), kind: r.kind, at: iso(r.at), outside, verdict: verdict(data, outside), data };
  });
  return Response.json({
    server: link ? { id: link.id, name: link.name, lastSeenAt: iso(link.last_seen_at), waiting: link.waiting } : null,
    report: (want && all.find((r) => r.id === want)) || all[0] || null,
    history: all.map(({ id, kind, at, verdict: v }) => ({ id, kind, at, tone: v.tone, title: v.title })),
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const { no } = await adminOnly(req);
  if (no) return no;
  const { id } = await params;
  if (!isId(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const r = await getSql()`UPDATE agent_links SET checkup_at = now() WHERE monitor_id = ${id}`;
  if (!r.count) return Response.json({ error: "Connect this site to a server first." }, { status: 409 });
  return Response.json({ ok: true }, { status: 202 });
}
