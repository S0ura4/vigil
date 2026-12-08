import { NextResponse } from "next/server";
import { getSql } from "@vigil/db";
import { currentUser } from "@/lib/auth";
import { deny, monitorAccess, NO_ACCESS } from "@/lib/access";

/*
 * Who gets this site's alert emails: the owner's and every co-owner's active recipients,
 * each switchable off for this one site. Owner, co-owner or admin.
 * GET -> [{ email, names, lists, muted }]   PUT { email, muted }
 */
type Ctx = { params: Promise<{ id: string }> };
type Row = { email: string; names: string[]; lists: string[]; muted: boolean };

async function guard(req: Request, id: string) {
  const me = await currentUser(req.headers);
  const a = me ? await monitorAccess(me, id) : NO_ACCESS;
  if (me && a.coOwner && me.role !== "viewer") return { me, no: null };
  return { me, no: deny(a, "manage") };
}

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { no } = await guard(req, id);
  if (no) return no;
  const rows = await getSql()<Row[]>`
    WITH owners AS (
      SELECT owner_id AS uid FROM monitors WHERE id = ${id} AND owner_id IS NOT NULL
      UNION SELECT user_id FROM monitor_shares WHERE monitor_id = ${id} AND co_owner
    )
    , grouped AS (
      SELECT lower(r.email) AS email, array_agg(DISTINCT r.name) AS names, array_agg(DISTINCT u.username) AS lists
      FROM recipients r JOIN owners o ON o.uid = r.owner_id JOIN users u ON u.id = r.owner_id
      WHERE r.active GROUP BY lower(r.email)
    )
    SELECT g.email, g.names, g.lists,
           EXISTS (SELECT 1 FROM monitor_recipient_mutes x WHERE x.monitor_id = ${id} AND x.email = g.email) AS muted
    FROM grouped g ORDER BY g.email`;
  return NextResponse.json(rows);
}

export async function PUT(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { me, no } = await guard(req, id);
  if (no || !me) return no ?? NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!email || typeof b.muted !== "boolean") return NextResponse.json({ error: "email and muted required" }, { status: 400 });
  const q = getSql();
  if (b.muted) {
    await q`INSERT INTO monitor_recipient_mutes (monitor_id, email, muted_by) VALUES (${id}, ${email}, ${me.id}) ON CONFLICT DO NOTHING`;
  } else {
    await q`DELETE FROM monitor_recipient_mutes WHERE monitor_id = ${id} AND email = ${email}`;
  }
  console.log(`[audit] ${new Date().toISOString()} recipient ${b.muted ? "muted" : "unmuted"} monitor=${id} by=${me.username}`);
  return NextResponse.json({ ok: true });
}
