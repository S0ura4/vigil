/*
 * Second opinion: what the checker in another location says about a site that is failing here.
 *   up      works from there              -> not an outage, whatever we see
 *   down    failed there twice in a row   -> both agree
 *   unsure  failed there once             -> hold on, it is being checked again
 *   waiting checker is online, no fresh answer yet
 *   none    no checker, offline, or it can't judge this site -> decide alone, as without a checker
 */
export type Opinion = "up" | "down" | "unsure" | "waiting" | "none";
export type SecondRow = { checkedAt: Date; fails: number; skipped: string | null };

const FRESH_MS = 120_000;
const ONLINE_MS = 120_000; // a round of checkups can keep it busy for a while
/** Extra failed checks to wait for an answer before deciding alone. */
export const WAIT_CHECKS = 2;

export function opinion(row: SecondRow | null, checkerSeenAt: Date | null, now: Date): Opinion {
  if (!checkerSeenAt || now.getTime() - checkerSeenAt.getTime() > ONLINE_MS) return "none";
  if (!row || now.getTime() - row.checkedAt.getTime() > FRESH_MS) return "waiting";
  if (row.skipped) return "none";
  return row.fails === 0 ? "up" : row.fails === 1 ? "unsure" : "down";
}
