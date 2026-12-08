import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { getSql } from "@vigil/db";
import type { AuthUser } from "./auth";

/*
 * Site (monitor) visibility, in one place.
 *   admin               : every site
 *   owner               : their own sites
 *   shared with them    : sites in monitor_shares for that user
 * Editing needs the editor/admin role AND (admin | owner | share.can_edit). Viewers are always read-only.
 * Sharing and deleting are owner/admin only.
 */

export type Access = { view: boolean; edit: boolean; manage: boolean; owner: boolean; coOwner: boolean; sharedEdit: boolean | null };
export const NO_ACCESS: Access = { view: false, edit: false, manage: false, owner: false, coOwner: false, sharedEdit: null };

/** WHERE fragment limiting `monitors` rows to what this user may see. */
export function monitorScope(u: Pick<AuthUser, "id" | "role">): SQL {
  if (u.role === "admin") return sql`true`;
  return sql`(monitors.owner_id = ${u.id} OR EXISTS (SELECT 1 FROM monitor_shares s WHERE s.monitor_id = monitors.id AND s.user_id = ${u.id}))`;
}

export async function monitorAccess(u: Pick<AuthUser, "id" | "role">, monitorId: string): Promise<Access> {
  if (!/^[0-9a-f-]{36}$/i.test(monitorId)) return NO_ACCESS;
  const [row] = await getSql()<Array<{ owner_id: string | null; can_edit: boolean | null; co_owner: boolean | null }>>`
    SELECT m.owner_id, s.can_edit, s.co_owner
    FROM monitors m LEFT JOIN monitor_shares s ON s.monitor_id = m.id AND s.user_id = ${u.id}
    WHERE m.id = ${monitorId}`;
  if (!row) return NO_ACCESS;
  const admin = u.role === "admin";
  const owner = row.owner_id === u.id;
  const shared = row.can_edit !== null;
  if (!admin && !owner && !shared) return NO_ACCESS;
  const canWrite = u.role !== "viewer";
  const coOwner = row.co_owner === true;
  return {
    view: true,
    edit: canWrite && (admin || owner || coOwner || row.can_edit === true),
    manage: canWrite && (admin || owner),
    owner,
    coOwner,
    sharedEdit: shared && !coOwner ? row.can_edit : null,
  };
}

/** For route handlers: 404 when you can't see it (don't reveal it exists), 403 when you can see but not do it. */
export function deny(a: Access, need: "view" | "edit" | "manage") {
  if (!a.view) return Response.json({ error: "Not found" }, { status: 404 });
  if (!a[need]) return Response.json({ error: need === "manage" ? "Only the owner or an admin can do that." : "You can view this site but not change it." }, { status: 403 });
  return null;
}
