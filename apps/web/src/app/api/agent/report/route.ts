import { getSql } from "@vigil/db";
import { cleanReport } from "@vigil/db/checkup";
import { agentFrom, isId, readBody } from "@/lib/agents";

const KINDS = ["auto", "checkup", "down"];

/** A finished checkup. Accepted only for a site linked to this very server. */
export async function POST(req: Request) {
  const agent = await agentFrom(req);
  if (!agent) return Response.json({ error: "unauthorized" }, { status: 401 });
  const b = await readBody(req);
  if (!b || !isId(b.monitorId) || !KINDS.includes(String(b.kind)) || (b.kind === "down" && !isId(b.incidentId))) return Response.json({ error: "Bad request" }, { status: 400 });
  const q = getSql();
  const monitorId = b.monitorId, kind = String(b.kind);
  const [link] = await q`SELECT 1 FROM agent_links WHERE monitor_id = ${monitorId} AND agent_id = ${agent.id}`;
  if (!link) return Response.json({ error: "Not linked" }, { status: 404 });
  const incidentId = kind === "down" ? (b.incidentId as string) : null;
  if (incidentId) {
    const [inc] = await q`SELECT 1 FROM incidents WHERE id = ${incidentId} AND monitor_id = ${monitorId}`;
    if (!inc) return Response.json({ error: "Unknown incident" }, { status: 404 });
  }
  const data = JSON.stringify(cleanReport(b.data)); // cast below: q.json() breaks once drizzle has used this client
  await q.begin(async (tx) => {
    if (kind === "auto") await tx`DELETE FROM agent_reports WHERE monitor_id = ${monitorId} AND kind = 'auto'`;
    const [s] = await tx<Array<{ status: string; category: string | null; last_latency_ms: number | null }>>`
      SELECT status, category, last_latency_ms FROM monitor_state WHERE monitor_id = ${monitorId}`;
    await tx`
      INSERT INTO agent_reports (monitor_id, agent_id, kind, incident_id, status, category, latency_ms, data)
      VALUES (${monitorId}, ${agent.id}, ${kind}, ${incidentId}, ${s?.status ?? null}, ${s?.category ?? null}, ${s?.last_latency_ms ?? null}, ${data}::text::jsonb)
      ON CONFLICT DO NOTHING`;
    if (kind === "checkup") await tx`UPDATE agent_links SET checkup_at = NULL WHERE monitor_id = ${monitorId}`;
  });
  return Response.json({ ok: true });
}
