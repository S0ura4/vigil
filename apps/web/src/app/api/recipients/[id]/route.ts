import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { recipients } from "@vigil/db";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  if (typeof b.active !== "boolean") return NextResponse.json({ error: "active must be boolean" }, { status: 400 });
  const [row] = await db().update(recipients).set({ active: b.active }).where(eq(recipients.id, id)).returning();
  return row ? NextResponse.json(row) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  await db().delete(recipients).where(eq(recipients.id, id));
  return new NextResponse(null, { status: 204 });
}
