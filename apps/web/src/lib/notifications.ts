import "server-only";
import { getSql } from "@vigil/db";
import type { AuthUser } from "./auth";

/*
 * Notifications are about "my sites": owned, co-owned or shared with me. The same set as the Overview,
 * admins included (other users' sites live on their Users-page row, not in your alerts).
 */
export type Down = { id: string; name: string; code: number | null; category: string | null; since: string | null };
export type Note = { id: string; kind: "down" | "up"; monitorId: string; name: string; at: string; code: number | null; category: string | null };

export async function notificationsFor(me: Pick<AuthUser, "id">) {
  const q = getSql();
  const mine = q`(m.owner_id = ${me.id} OR EXISTS (SELECT 1 FROM monitor_shares s WHERE s.monitor_id = m.id AND s.user_id = ${me.id}))`;
  const [down, items, [seen]] = await Promise.all([
    q<Down[]>`
      SELECT m.id, m.name, st.last_status_code AS code, st.category::text AS category, st.last_change_at AS since
      FROM monitors m JOIN monitor_state st ON st.monitor_id = m.id
      WHERE st.status = 'down' AND NOT m.paused AND ${mine} ORDER BY st.last_change_at`,
    q<Note[]>`
      SELECT * FROM (
        SELECT i.id::text || ':d' AS id, 'down' AS kind, m.id AS "monitorId", m.name, i.started_at AS at, i.status_code AS code, i.category::text AS category
        FROM incidents i JOIN monitors m ON m.id = i.monitor_id WHERE ${mine} AND i.started_at > now() - interval '7 days'
        UNION ALL
        SELECT i.id::text || ':u', 'up', m.id, m.name, i.ended_at, i.status_code, i.category::text
        FROM incidents i JOIN monitors m ON m.id = i.monitor_id WHERE ${mine} AND i.ended_at > now() - interval '7 days'
      ) x ORDER BY at DESC LIMIT 60`,
    q<Array<{ seen: string | null }>>`SELECT notifications_seen_at AS seen FROM users WHERE id = ${me.id}`,
  ]);
  const seenAt = seen?.seen ? new Date(seen.seen).getTime() : 0;
  return { down, items, unread: items.filter((n) => new Date(n.at).getTime() > seenAt).length, seenAt: seen?.seen ?? null };
}
