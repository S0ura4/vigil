/**
 * Signed session cookie: "<userId>.<sessionVersion>.<expiresAtMs>.<hex HMAC-SHA256>".
 * The signature proves the cookie is ours; the version is compared with users.session_version on every request,
 * so a password reset, disable or delete signs that person out everywhere at once.
 * Uses Web Crypto so it runs both in proxy.ts and in route handlers.
 */
export const SESSION_COOKIE = "vigil_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const enc = new TextEncoder();

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`vigil-v2:${process.env.SESSION_SECRET ?? ""}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Buffer.from(sig).toString("hex");
}

export function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function createSession(userId: string, version: number): Promise<string> {
  const body = `${userId}.${version}.${Date.now() + SESSION_TTL_MS}`;
  return `${body}.${await hmac(body)}`;
}

export type SessionClaims = { userId: string; version: number };

export async function verifySession(token: string | undefined): Promise<SessionClaims | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [userId, ver, exp, sig] = parts;
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !/^\d+$/.test(ver) || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return null;
  if (!safeEqual(sig, await hmac(`${userId}.${ver}.${exp}`))) return null;
  return { userId, version: Number(ver) };
}

export const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: Math.floor(SESSION_TTL_MS / 1000),
});

// ---------------------------------------------------------------- impersonation ("view as")
/** Second cookie, only honoured next to a valid admin session: "<targetId>.<adminId>.<expiresAtMs>.<sig>". */
export const IMP_COOKIE = "vigil_imp";
export const IMP_TTL_MS = 60 * 60 * 1000;

export async function createImpersonation(targetId: string, adminId: string): Promise<string> {
  const body = `imp.${targetId}.${adminId}.${Date.now() + IMP_TTL_MS}`;
  return `${body.slice(4)}.${await hmac(body)}`;
}

export async function verifyImpersonation(token: string | undefined): Promise<{ targetId: string; adminId: string } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [targetId, adminId, exp, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return null;
  if (!safeEqual(sig, await hmac(`imp.${targetId}.${adminId}.${exp}`))) return null;
  return { targetId, adminId };
}
