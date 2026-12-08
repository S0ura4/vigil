import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

/** Session gate: everything except /login and /api/auth/* needs a valid vigil_session cookie. */
const PUBLIC = ["/login", "/api/auth/login"];

export async function proxy(req: NextRequest) {
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASS) {
    return new NextResponse("Vigil: ADMIN_USER / ADMIN_PASS not set", { status: 503 });
  }
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.includes(pathname)) return NextResponse.next();
  if (await verifySession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
