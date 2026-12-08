import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { recipients } from "@vigil/db";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (typeof b.active !== "boolean") return NextResponse.json({ error: "active must be boolean" }, { status: 400 });
  const [row] = await db().update(recipients).set({ active: b.active }).where(and(eq(recipients.id, id), eq(recipients.ownerId, me.id))).returning();
  return row ? NextResponse.json(row) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await db().delete(recipients).where(and(eq(recipients.id, id), eq(recipients.ownerId, me.id)));
  return new NextResponse(null, { status: 204 });
}
