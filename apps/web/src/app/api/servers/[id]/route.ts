import { getSql } from "@vigil/db";
import { adminOnly, audit, isId, issueCode } from "@/lib/agents";

type Ctx = { params: Promise<{ id: string }> };

/** A new one-time code (reconnect). The old token keeps working until the new code is used. */
export async function POST(req: Request, { params }: Ctx) {
  const { me, no } = await adminOnly(req);
  if (no) return no;
  const { id } = await params;
  const code = isId(id) ? await issueCode(id) : null;
  if (!code) return Response.json({ error: "Not found" }, { status: 404 });
  audit(`server new code agent=${id} by=${me.username}`);
  return Response.json({ id, code });
}

/** { checker: true|false }: use this server as the second checker. One at a time, so choosing one replaces the other. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { me, no } = await adminOnly(req);
  if (no) return no;
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  if (!isId(id) || typeof b?.checker !== "boolean") return Response.json({ error: "checker must be true or false" }, { status: 400 });
  const r = await getSql()`UPDATE agents SET checker = (id = ${id} AND ${b.checker}) WHERE id = ${id} OR (${b.checker} AND checker)`;
  if (!r.count) return Response.json({ error: "Not found" }, { status: 404 });
  audit(`server second-checker=${b.checker} agent=${id} by=${me.username}`);
  return Response.json({ ok: true });
}

/** Disconnect: the token stops working at once. Saved checkups stay with their sites. */
export async function DELETE(req: Request, { params }: Ctx) {
  const { me, no } = await adminOnly(req);
  if (no) return no;
  const { id } = await params;
  if (!isId(id)) return Response.json({ error: "Not found" }, { status: 404 });
  await getSql()`DELETE FROM agents WHERE id = ${id}`;
  audit(`server disconnected agent=${id} by=${me.username}`);
  return new Response(null, { status: 204 });
}
