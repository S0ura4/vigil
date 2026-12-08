import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_MS, createSession, safeEqual } from "@/lib/session";

// Simple in-memory brute-force brake: 10 failed attempts per IP per 15 minutes.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 10;
const fails = new Map<string, { n: number; since: number }>();

function clientIp(req: NextRequest) {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

function safeNext(v: FormDataEntryValue | null) {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

function back(req: NextRequest, path: string) {
  // Relative to the public host (Nginx passes Host), so redirects never point at the container port.
  const host = req.headers.get("host") ?? "localhost";
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  return NextResponse.redirect(new URL(path, `${proto}://${host}`), 303);
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const next = safeNext(form.get("next"));
  const ip = clientIp(req);

  const rec = fails.get(ip);
  if (rec && Date.now() - rec.since < WINDOW_MS && rec.n >= MAX_FAILS) {
    return back(req, `/login?error=locked&next=${encodeURIComponent(next)}`);
  }

  const user = String(form.get("username") ?? "");
  const pass = String(form.get("password") ?? "");
  const ok = safeEqual(user, process.env.ADMIN_USER ?? "") && safeEqual(pass, process.env.ADMIN_PASS ?? "");

  if (!ok) {
    const cur = rec && Date.now() - rec.since < WINDOW_MS ? rec : { n: 0, since: Date.now() };
    fails.set(ip, { n: cur.n + 1, since: cur.since });
    return back(req, `/login?error=invalid&next=${encodeURIComponent(next)}`);
  }

  fails.delete(ip);
  const res = back(req, next);
  res.cookies.set(SESSION_COOKIE, await createSession(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return res;
}
