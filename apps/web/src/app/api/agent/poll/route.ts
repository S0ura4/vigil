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
      sites = ${JSON.stringify(cleanSites(b.sites))}::text::jsonb, server = ${JSON.stringify(server)}::text::jsonb, checker_ready = ${b.checker === true} WHERE id = ${agent.id}`;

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

  // Second checker: sites that fail for Vigil right now. A site that is down is only looked at just before Vigil's own (slower) next check.
  const second = b.checker !== true ? [] : await q<Array<{ monitorId: string; url: string; timeoutSec: number }>>`
    SELECT m.id AS "monitorId", m.url, ceil(m.timeout_ms / 1000.0)::int AS "timeoutSec"
    FROM agents a, monitors m JOIN monitor_state s ON s.monitor_id = m.id LEFT JOIN second_checks c ON c.monitor_id = m.id AND c.agent_id = ${agent.id}
    WHERE a.id = ${agent.id} AND a.checker AND NOT m.paused AND m.keyword IS NULL
      AND (s.consecutive_fails > 0 OR s.status = 'down')
      AND (c.checked_at IS NULL OR c.checked_at < now() - interval '25 seconds')
      AND (s.status <> 'down' OR s.next_check_at IS NULL OR s.next_check_at < now() + interval '60 seconds')
    ORDER BY c.checked_at NULLS FIRST LIMIT 40`;
  return Response.json({ pollSec: second.length ? 10 : POLL_SEC, jobs, second });
}
