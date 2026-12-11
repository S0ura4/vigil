import { NextResponse, type NextRequest } from "next/server";
import { IMP_COOKIE, SESSION_COOKIE, verifyImpersonation, verifySession } from "@/lib/session";
import { allowed, loadUser, H_ACTOR, H_NAME, H_ROLE, H_USER } from "@/lib/auth";
import { ARTICLES } from "@/lib/articles";

/** Session gate: everything else needs a valid session for an active user. Logout is open so it also works after the session has ended. */
const PUBLIC = ["/login", "/api/auth/login", "/api/auth/logout", "/signup", "/api/auth/signup", "/welcome", "/check"];
// Whole subtrees that are public: the blog and the signed-out API (rate limited in the handlers).
// /agent = the server script itself (no secrets in it); /api/agent = its calls, checked by token in the handlers.
const PUBLIC_PREFIX = ["/blog", "/api/public", "/agent", "/api/agent"];

export async function proxy(req: NextRequest) {
  if (!process.env.SESSION_SECRET) {
    return new NextResponse("Vigil: SESSION_SECRET not set", { status: 503 });
  }
  const { pathname, search } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  // Strip identity headers a client might try to send; only the proxy sets them.
  const headers = new Headers(req.headers);
  headers.delete(H_USER); headers.delete(H_ROLE); headers.delete(H_NAME); headers.delete(H_ACTOR);

  // Unknown article: a real 404 status (the app-wide loading screen would otherwise stream a 200 first).
  const blog = /^\/blog\/([^/]+)\/?$/.exec(pathname);
  if (blog && !ARTICLES.some((a) => a.slug === blog[1])) return new NextResponse("<!doctype html><title>Not found · Vigil</title><p>That article doesn't exist. <a href=\"/blog\">All articles</a></p>", { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  if (PUBLIC.includes(pathname) || PUBLIC_PREFIX.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next({ request: { headers } });

  const claims = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  const user = claims ? await loadUser(claims.userId) : null;
  const valid = !!user && !user.disabled && user.sessionVersion === claims!.version;

  if (!valid) {
    // Signed-out visitors to the root get the landing page (same URL); everything else goes to sign-in.
    if (pathname === "/" && !isApi) {
      const res = NextResponse.rewrite(new URL("/welcome", req.url), { request: { headers } });
      if (claims) res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
      return res;
    }
    const res = isApi
      ? NextResponse.json({ error: "unauthorized" }, { status: 401 })
      : NextResponse.redirect(Object.assign(req.nextUrl.clone(), {
          pathname: "/login",
          search: pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`,
        }));
    if (claims) res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 }); // stale/revoked cookie
    return res;
  }

  // Admin "view as": act with the target's identity and permissions. Only valid next to the issuing admin's own session,
  // and only while that person is still an active admin. Stopping (/api/auth/impersonate) is always allowed.
  let actor: typeof user | null = null;
  let effective = user;
  const imp = await verifyImpersonation(req.cookies.get(IMP_COOKIE)?.value);
  if (imp) {
    const target = imp.adminId === user.id && user.role === "admin" ? await loadUser(imp.targetId) : null;
    if (target && !target.disabled && target.role !== "admin") {
      actor = user;
      effective = target;
    } else if (pathname !== "/api/auth/impersonate") {
      // Stale "view as" cookie (expired target, admin demoted, someone else's cookie): drop it and start over as yourself.
      const res = isApi
        ? NextResponse.json({ error: "View-as session ended. Reload the page." }, { status: 409 })
        : NextResponse.redirect(Object.assign(req.nextUrl.clone(), { pathname: "/", search: "" }));
      res.cookies.set(IMP_COOKIE, "", { path: "/", maxAge: 0 });
      return res;
    }
  }
  if (pathname === "/api/auth/impersonate") {
    // Starting needs a real admin (checked in the handler); stopping works from inside a session.
    headers.set(H_USER, user.id);
    headers.set(H_ROLE, user.role);
    headers.set(H_NAME, user.username);
    return NextResponse.next({ request: { headers } });
  }

  if (!allowed(effective.role, req.method, pathname)) {
    if (isApi) return NextResponse.json({ error: `Your account (${effective.role}) can't do that.` }, { status: 403 });
    return NextResponse.redirect(Object.assign(req.nextUrl.clone(), { pathname: "/", search: "" }));
  }

  headers.set(H_USER, effective.id);
  headers.set(H_ROLE, effective.role);
  headers.set(H_NAME, effective.username);
  if (actor) headers.set(H_ACTOR, actor.username);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|landing/).*)"],
};
