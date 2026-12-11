import { getSql } from "@vigil/db";
import { adminOnly, audit, issueCode } from "@/lib/agents";

/** { name } -> a new server entry and its one-time code (shown once). */
export async function POST(req: Request) {
  const { me, no } = await adminOnly(req);
  if (no) return no;
  const b = await req.json().catch(() => ({}));
  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (!name) return Response.json({ error: "Give the server a name" }, { status: 400 });
  const [a] = await getSql()<Array<{ id: string }>>`INSERT INTO agents (name, created_by) VALUES (${name}, ${me.id}) RETURNING id`;
  audit(`server added agent=${a.id} name=${JSON.stringify(name)} by=${me.username}`);
  return Response.json({ id: a.id, code: await issueCode(a.id) }, { status: 201 });
}
