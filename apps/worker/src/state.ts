import type { MonitorStatus } from "@vigil/db";
import { WAIT_CHECKS, type Opinion } from "./second";

export type StateSnapshot = {
  status: MonitorStatus;
  consecutiveFails: number;
  consecutiveOks: number;
  /** While down: when we last told anyone about this outage. null = nobody has been told yet. */
  lastAlertAt: Date | null;
};

/** What happened to the site. Opens and closes incidents. */
export type StateEvent = "down" | "recovered" | null;
/** What to tell people, if anything. */
export type Notice = "down" | "recovered" | "reminder" | null;

export type TransitionOpts = {
  failThreshold: number;
  recoverThreshold: number;
  /** Only alert once the site has been down this long. 0 = alert as soon as it is down. */
  alertAfterMinutes: number;
  reminderMinutes: number;
  /** Start of the current outage, when the site is already down. */
  downSince: Date | null;
  now: Date;
  /** What the checker in another location says (second.ts). */
  second?: Opinion;
};

/**
 * Pure state machine. The site's status changes right away; people are only told about outages that last.
 *   UP --fail--> PENDING --N fails--> DOWN (incident opens, no alert yet)
 *   DOWN for >= alertAfterMinutes -> down alert
 *   DOWN for > reminderMinutes since last alert -> reminder
 *   DOWN --M oks--> UP (recovered alert, only if the down alert went out)
 * With a second checker, DOWN needs both: while the site works from there it stays PENDING, and an outage ends once it works there again.
 */
export function transition(prev: StateSnapshot, ok: boolean, o: TransitionOpts): { next: StateSnapshot; event: StateEvent; notify: Notice } {
  if (ok) {
    const oks = prev.consecutiveOks + 1;
    if (prev.status === "down") {
      if (oks >= o.recoverThreshold) {
        const told = prev.lastAlertAt !== null;
        return {
          next: { status: "up", consecutiveFails: 0, consecutiveOks: oks, lastAlertAt: told ? o.now : null },
          event: "recovered",
          notify: told ? "recovered" : null,
        };
      }
      return { next: { ...prev, consecutiveFails: 0, consecutiveOks: oks }, event: null, notify: null };
    }
    return { next: { ...prev, status: "up", consecutiveFails: 0, consecutiveOks: oks }, event: null, notify: null };
  }

  const fails = prev.consecutiveFails + 1;
  const second = o.second ?? "none";
  if (second === "up") {
    if (prev.status !== "down") return { next: { ...prev, status: "pending", consecutiveFails: fails, consecutiveOks: 0 }, event: null, notify: null };
    const oks = prev.consecutiveOks + 1;
    if (oks < o.recoverThreshold) return { next: { ...prev, consecutiveFails: fails, consecutiveOks: oks }, event: null, notify: null };
    const told = prev.lastAlertAt !== null;
    return { next: { status: "pending", consecutiveFails: fails, consecutiveOks: 0, lastAlertAt: told ? o.now : null }, event: "recovered", notify: told ? "recovered" : null };
  }
  const elapsed = (since: Date, minutes: number) => o.now.getTime() - since.getTime() >= minutes * 60_000;
  if (prev.status === "down") {
    let notify: Notice = null;
    if (!prev.lastAlertAt) {
      if (!o.downSince || elapsed(o.downSince, o.alertAfterMinutes)) notify = "down";
    } else if (o.reminderMinutes > 0 && elapsed(prev.lastAlertAt, o.reminderMinutes)) {
      notify = "reminder";
    }
    return {
      next: { ...prev, consecutiveFails: fails, consecutiveOks: 0, lastAlertAt: notify ? o.now : prev.lastAlertAt },
      event: null,
      notify,
    };
  }
  const hold = second === "unsure" || (second === "waiting" && fails < o.failThreshold + WAIT_CHECKS);
  if (fails >= o.failThreshold && !hold) {
    const now = o.alertAfterMinutes <= 0;
    return {
      next: { status: "down", consecutiveFails: fails, consecutiveOks: 0, lastAlertAt: now ? o.now : null },
      event: "down",
      notify: now ? "down" : null,
    };
  }
  return { next: { ...prev, status: "pending", consecutiveFails: fails, consecutiveOks: 0 }, event: null, notify: null };
}
