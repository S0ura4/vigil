import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { monitors, monitorState } from "@vigil/db";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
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

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  await db().delete(monitors).where(eq(monitors.id, id));
  return new NextResponse(null, { status: 204 });
}
