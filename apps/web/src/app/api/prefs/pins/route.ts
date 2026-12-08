import { NextResponse } from "next/server";
import { getSql } from "@vigil/db";
import { currentUser } from "@/lib/auth";
import { monitorScope } from "@/lib/access";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/** PUT { ids: [...] }: the full pinned list, in order. Anything not listed is unpinned. Only sites you can see are kept. */
export async function PUT(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const raw: string[] = Array.isArray(b.ids) ? (b.ids as unknown[]).map(String) : [];
  const ids = [...new Set(raw)].filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
  const visible = ids.length
    ? new Set(((await db().execute(sql`SELECT id FROM monitors WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND ${monitorScope(me)}`)) as unknown as Array<{ id: string }>).map((r) => r.id))
    : new Set<string>();
  const keep = ids.filter((i) => visible.has(i));
  const q = getSql();
  await q.begin(async (tx) => {
    await tx`DELETE FROM monitor_pins WHERE user_id = ${me.id}`;
    if (keep.length) await tx`INSERT INTO monitor_pins ${tx(keep.map((monitor_id, position) => ({ user_id: me.id, monitor_id, position })))}`;
  });
  return NextResponse.json({ pinned: keep });
}
