import { getSql } from "@vigil/db";
import { parseExpected } from "@vigil/db/expected";
import { agentFrom, isId, readBody } from "@/lib/agents";

const n = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null);

/** Answers from the second checker: does a site that fails for Vigil work from there? Only the server an admin picked may say. */
export async function POST(req: Request) {
  const agent = await agentFrom(req);
  if (!agent) return Response.json({ error: "unauthorized" }, { status: 401 });
  const b = await readBody(req);
  if (!b || !Array.isArray(b.results)) return Response.json({ error: "Bad request" }, { status: 400 });
  const q = getSql();
  const [chosen] = await q`SELECT 1 FROM agents WHERE id = ${agent.id} AND checker`;
  if (!chosen) return Response.json({ error: "Not the second checker" }, { status: 403 });
  let saved = 0;
  for (const x of b.results.slice(0, 60) as Array<Record<string, unknown>>) {
    if (!x || !isId(x.monitorId)) continue;
    const [m] = await q<Array<{ expected_codes: string }>>`SELECT expected_codes FROM monitors WHERE id = ${x.monitorId} AND NOT paused AND keyword IS NULL`;
    if (!m) continue;
    const code = n(x.code, 999) || null;
    const ok = code !== null && parseExpected(m.expected_codes)(code);
    const text = (v: unknown) => (typeof v === "string" && v ? v.replace(/[\u0000-\u001f]/g, " ").slice(0, 200) : null);
    await q`
      INSERT INTO second_checks (monitor_id, agent_id, checked_at, status_code, latency_ms, error, skipped, fails)
      VALUES (${x.monitorId}, ${agent.id}, now(), ${code}, ${n(x.ms, 600_000)}, ${text(x.error)}, ${text(x.skipped)}, ${ok ? 0 : 1})
      ON CONFLICT (monitor_id) DO UPDATE SET agent_id = EXCLUDED.agent_id, checked_at = EXCLUDED.checked_at, status_code = EXCLUDED.status_code,
        latency_ms = EXCLUDED.latency_ms, error = EXCLUDED.error, skipped = EXCLUDED.skipped,
        -- Fails only add up within one spell of trouble, not across days.
        fails = CASE WHEN EXCLUDED.fails = 0 THEN 0 WHEN second_checks.checked_at > now() - interval '3 minutes' THEN second_checks.fails + 1 ELSE 1 END`;
    saved++;
  }
  return Response.json({ saved });
}
