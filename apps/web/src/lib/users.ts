import "server-only";
import { getSql, type UserRole } from "@vigil/db";
import { ROLES } from "./auth";

export type UserSite = { id: string; name: string; status: string; paused: boolean; co: boolean };
export type UserRow = { id: string; username: string; name: string | null; role: UserRole; disabled: boolean; createdAt: string; lastLoginAt: string | null; sites: UserSite[] };

export async function listUsers(): Promise<UserRow[]> {
  return getSql()<UserRow[]>`
    SELECT u.id, u.username, u.name, u.role, u.disabled, u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt",
      -- Sites this user added (owner) or also added themselves (co-owner).
      coalesce((
        SELECT json_agg(json_build_object('id', m.id, 'name', m.name, 'status', coalesce(st.status::text, 'unknown'), 'paused', m.paused, 'co', m.owner_id IS DISTINCT FROM u.id) ORDER BY m.name)
        FROM monitors m LEFT JOIN monitor_state st ON st.monitor_id = m.id
        WHERE m.owner_id = u.id OR EXISTS (SELECT 1 FROM monitor_shares s WHERE s.monitor_id = m.id AND s.user_id = u.id AND s.co_owner)
      ), '[]'::json) AS sites
    FROM users u ORDER BY (u.role = 'admin') DESC, u.username`;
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
