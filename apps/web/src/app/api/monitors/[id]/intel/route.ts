import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { monitors, siteIntel } from "@vigil/db";
import { refreshIntel } from "@vigil/db/intel";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const [row] = await db().select().from(siteIntel).where(eq(siteIntel.monitorId, id));
  return NextResponse.json(row ?? null);
}

/** Re-gather DNS / CDN / hosting / TLS / domain details now. */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const [m] = await db().select({ url: monitors.url }).from(monitors).where(eq(monitors.id, id));
  if (!m) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const data = await refreshIntel(db(), id, m.url);
    return NextResponse.json({ data });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
