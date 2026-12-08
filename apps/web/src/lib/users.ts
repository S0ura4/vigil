import "server-only";
import { getSql, type UserRole } from "@vigil/db";
import { ROLES } from "./auth";

export type UserRow = { id: string; username: string; name: string | null; role: UserRole; disabled: boolean; createdAt: string; lastLoginAt: string | null };

export async function listUsers(): Promise<UserRow[]> {
  return getSql()<UserRow[]>`
    SELECT id, username, name, role, disabled, created_at AS "createdAt", last_login_at AS "lastLoginAt"
    FROM users ORDER BY (role = 'admin') DESC, username`;
}

export const USERNAME_RE = /^[a-z0-9][a-z0-9._@-]{1,63}$/;
export const isRole = (r: unknown): r is UserRole => typeof r === "string" && (ROLES as string[]).includes(r);

/** Would this change leave nobody able to manage users? */
export async function wouldOrphanAdmins(userId: string, change: { role?: UserRole; disabled?: boolean; deleted?: boolean }) {
  const [{ n }] = await getSql()<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND NOT disabled AND id <> ${userId}`;
  if (n > 0) return false;
  const [me] = await getSql()<Array<{ role: UserRole; disabled: boolean }>>`SELECT role, disabled FROM users WHERE id = ${userId}`;
  if (!me || me.role !== "admin" || me.disabled) return false; // they aren't the last admin
  return !!change.deleted || change.disabled === true || (change.role !== undefined && change.role !== "admin");
}
