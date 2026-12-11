import { getSql, type UserRole } from "@vigil/db";

/*
 * Who is signed in, and what they may do. Used by proxy.ts (every request) and by route handlers.
 * The user row is cached for 10s per process so the proxy costs ~nothing; any change to a user clears the cache.
 */

export type AuthUser = { id: string; username: string; name: string | null; role: UserRole; disabled: boolean; sessionVersion: number };
export const ROLES: UserRole[] = ["admin", "editor", "viewer"];
export const ROLE_INFO: Record<UserRole, string> = {
  admin: "Sees and manages every site and user",
  editor: "Adds and manages their own sites and alert recipients; can edit sites shared with edit rights",
  viewer: "Read-only: sees only sites shared with them"
};

const TTL_MS = 10_000;
const g = globalThis as unknown as { __vigilUsers?: Map<string, { at: number; u: AuthUser | null }> };
const userCache = (g.__vigilUsers ??= new Map());

export function forgetUser(id?: string) {
  if (id) userCache.delete(id);
  else userCache.clear();
}

export async function loadUser(id: string): Promise<AuthUser | null> {
  const hit = userCache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.u;
  const rows = await getSql()<AuthUser[]>`
    SELECT id, username, name, role, disabled, session_version AS "sessionVersion" FROM users WHERE id = ${id}`;
  const u = rows[0] ?? null;
  userCache.set(id, { at: Date.now(), u });
  return u;
}

/**
 * The permission policy, in one place. Pages are GET; anything that changes data is a non-GET /api/* call.
 *   viewer: may read everything except user management
 *   editor: may also change monitors / recipients / watchlist / CVE fetches
 *   admin : may also manage users
 * Everyone may change their own password (/api/account/*) and sign out.
 */
export function allowed(role: UserRole, method: string, pathname: string): boolean {
  const isUsers = pathname === "/users" || pathname.startsWith("/users/") || pathname.startsWith("/api/users");
  const isServers = pathname === "/servers" || pathname.startsWith("/servers/") || pathname.startsWith("/api/servers");
  if (isUsers || isServers) return role === "admin";
  if (pathname.startsWith("/api/account/") || pathname === "/api/auth/logout") return true;
  // Personal layout (pins / order) is allowed for every role, viewers included.
  if (pathname === "/api/prefs/pins" || pathname === "/api/notifications") return true;
  // The CVE watchlist is shared by everyone, so only admins change it.
  if (pathname.startsWith("/api/cve/watchlist") && method !== "GET" && method !== "HEAD") return role === "admin";
  const reading = method === "GET" || method === "HEAD";
  if (reading) return true;
  return role === "admin" || role === "editor";
}

/** Headers the proxy sets for pages/handlers (any incoming copies are overwritten, so they can't be spoofed). */
export const H_USER = "x-vigil-user";
export const H_ROLE = "x-vigil-role";
export const H_NAME = "x-vigil-username";
/** Set only while an admin is viewing as someone else: the admin's username. */
export const H_ACTOR = "x-vigil-actor";

/** Inside a route handler or server component: the signed-in user, as resolved by the proxy. */
export async function currentUser(h: Headers): Promise<AuthUser | null> {
  const id = h.get(H_USER);
  return id ? loadUser(id) : null;
}
