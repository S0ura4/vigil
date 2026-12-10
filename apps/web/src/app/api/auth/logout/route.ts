import { NextResponse, type NextRequest } from "next/server";
import { IMP_COOKIE, SESSION_COOKIE } from "@/lib/session";

function to(req: NextRequest, path: string) {
  const host = req.headers.get("host") ?? "localhost";
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  return NextResponse.redirect(new URL(path, `${proto}://${host}`), 303);
}

// Works with or without a live session, so an expired one still ends on the sign-in page.
export async function POST(req: NextRequest) {
  // Another website must not be able to sign people out by submitting a form here.
  if (req.headers.get("sec-fetch-site") === "cross-site") return to(req, "/");
  const res = to(req, "/login");
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(IMP_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

// Opening the address directly (reload, history) changes nothing and just goes home.
export async function GET(req: NextRequest) {
  return to(req, "/");
}
