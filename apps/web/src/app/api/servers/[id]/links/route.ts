import { getSql } from "@vigil/db";
import { cleanSites } from "@vigil/db/checkup";
import { adminOnly, audit, bareHost, isId } from "@/lib/agents";

type Ctx = { params: Promise<{ id: string }> };

/** { monitorId, on }: tie a monitored site to this server, or undo it. The site must be one the server really has. */
export async function PUT(req: Request, { params }: Ctx) {
  const { me, no } = await adminOnly(req);
  if (no) return no;
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  if (!isId(id) || !isId(b?.monitorId) || typeof b.on !== "boolean") return Response.json({ error: "monitorId and on required" }, { status: 400 });
  const q = getSql();
  if (!b.on) {
    await q`DELETE FROM agent_links WHERE monitor_id = ${b.monitorId} AND agent_id = ${id}`;
  } else {
    const [[a], [m]] = await Promise.all([
      q<Array<{ sites: unknown }>>`SELECT sites FROM agents WHERE id = ${id}`,
      q<Array<{ url: string }>>`SELECT url FROM monitors WHERE id = ${b.monitorId}`,
    ]);
    if (!a || !m) return Response.json({ error: "Not found" }, { status: 404 });
    const host = new URL(m.url).hostname.toLowerCase();
    if (!cleanSites(a.sites).some((s) => s.host === bareHost(host))) return Response.json({ error: "That site was not found on this server." }, { status: 409 });
    await q`
      INSERT INTO agent_links (monitor_id, agent_id, host) VALUES (${b.monitorId}, ${id}, ${host})
      ON CONFLICT (monitor_id) DO UPDATE SET agent_id = EXCLUDED.agent_id, host = EXCLUDED.host, checkup_at = NULL`;
  }
  audit(`server ${b.on ? "link" : "unlink"} agent=${id} monitor=${b.monitorId} by=${me.username}`);
  return Response.json({ ok: true });
}
