import { NextResponse, type NextRequest } from "next/server";
import { IMP_COOKIE, SESSION_COOKIE } from "@/lib/session";

export async function POST(req: NextRequest) {
  const host = req.headers.get("host") ?? "localhost";
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  const res = NextResponse.redirect(new URL("/login", `${proto}://${host}`), 303);
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(IMP_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
