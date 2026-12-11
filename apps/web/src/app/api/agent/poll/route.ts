import { getSql } from "@vigil/db";
import { cleanServer, cleanSites } from "@vigil/db/checkup";
import { agentFrom, AUTO_MINUTES, POLL_SEC, readBody } from "@/lib/agents";

/** The agent's regular check-in: stores how the server is doing and answers with the sites that need a checkup now. */
export async function POST(req: Request) {
  const agent = await agentFrom(req);
  if (!agent) return Response.json({ error: "unauthorized" }, { status: 401 });
  const b = await readBody(req);
  if (!b) return Response.json({ error: "Bad request" }, { status: 400 });
  const q = getSql();
  const server = cleanServer(b.server);
  await q`
    UPDATE agents SET last_seen_at = now(), hostname = ${server.hostname}, version = ${String(b.version ?? "").slice(0, 20)},
      sites = ${q.json(cleanSites(b.sites) as never)}, server = ${q.json(server as never)} WHERE id = ${agent.id}`;

  // One job per site: someone pressed the button > a new outage has no snapshot yet > the regular refresh.
  const rows = await q<Array<{ monitor_id: string; host: string; url: string; incident: string | null; kind: string | null }>>`
    SELECT l.monitor_id, l.host, m.url, s.open_incident_id AS incident,
      CASE
        WHEN l.checkup_at > now() - interval '10 minutes' THEN 'checkup'
        WHEN m.paused THEN NULL
        WHEN s.open_incident_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_reports r WHERE r.incident_id = s.open_incident_id AND r.kind = 'down') THEN 'down'
        WHEN NOT EXISTS (SELECT 1 FROM agent_reports r WHERE r.monitor_id = m.id AND r.kind = 'auto' AND r.at > now() - make_interval(mins => ${AUTO_MINUTES})) THEN 'auto'
      END AS kind
    FROM agent_links l JOIN monitors m ON m.id = l.monitor_id LEFT JOIN monitor_state s ON s.monitor_id = m.id
    WHERE l.agent_id = ${agent.id}`;
  const jobs = rows.filter((r) => r.kind).map((r) => {
    let path = "/";
    try { path = new URL(r.url).pathname; } catch { /* keep "/" */ }
    return { monitorId: r.monitor_id, host: r.host, path, kind: r.kind, incidentId: r.kind === "down" ? r.incident : null };
  });
  return Response.json({ pollSec: POLL_SEC, jobs });
}
