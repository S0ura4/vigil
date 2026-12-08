import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { monitors, monitorState } from "@vigil/db";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { deny, monitorAccess, NO_ACCESS } from "@/lib/access";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const me = await currentUser(req.headers);
  const no = deny(me ? await monitorAccess(me, id) : NO_ACCESS, "edit");
  if (no) return no;
  const b = await req.json().catch(() => ({}));
  const set: Partial<typeof monitors.$inferInsert> = {};
  if (typeof b.paused === "boolean") set.paused = b.paused;
  if (typeof b.name === "string" && b.name.trim()) set.name = b.name.trim();
  if (Number.isFinite(b.intervalSec)) set.intervalSec = Math.max(30, Math.min(3600, b.intervalSec));
  if (Number.isFinite(b.timeoutMs)) set.timeoutMs = Math.max(1000, Math.min(60000, b.timeoutMs));
  if (Number.isFinite(b.slowMs)) set.slowMs = Math.max(100, b.slowMs);
  if (typeof b.keyword === "string") set.keyword = b.keyword || null;
  if (Array.isArray(b.tags)) set.tags = b.tags.map(String).slice(0, 10);
  if (!Object.keys(set).length) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  const [row] = await db().update(monitors).set(set).where(eq(monitors.id, id)).returning();
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (set.paused !== undefined) {
    await db().update(monitorState).set({ status: set.paused ? "paused" : "unknown", consecutiveFails: 0, consecutiveOks: 0 }).where(eq(monitorState.monitorId, id));
  }
  return NextResponse.json(row);
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const me = await currentUser(req.headers);
  const access = me ? await monitorAccess(me, id) : NO_ACCESS;
  // A co-owner removing "their" site only unlinks themselves; the site stays for its other owners.
  if (me && access.coOwner && !access.manage) {
    await db().execute(sql`DELETE FROM monitor_shares WHERE monitor_id = ${id} AND user_id = ${me.id}`);
    return new NextResponse(null, { status: 204 });
  }
  const no = deny(access, "manage");
  if (no) return no;
  await db().delete(monitors).where(eq(monitors.id, id));
  return new NextResponse(null, { status: 204 });
}
