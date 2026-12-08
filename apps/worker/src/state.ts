import type { MonitorStatus } from "@vigil/db";

export type StateSnapshot = {
  status: MonitorStatus;
  consecutiveFails: number;
  consecutiveOks: number;
  lastAlertAt: Date | null;
};

export type AlertEvent = "down" | "recovered" | "reminder" | null;

export type TransitionOpts = { failThreshold: number; recoverThreshold: number; reminderMinutes: number; now: Date };

/**
 * Pure state machine. Alerts fire on transitions, never on every failed check.
 *   UP --fail--> PENDING --N fails--> DOWN (alert)
 *   DOWN --M oks--> UP (recovered alert)
 *   DOWN for > reminderMinutes since last alert -> reminder
 */
export function transition(prev: StateSnapshot, ok: boolean, o: TransitionOpts): { next: StateSnapshot; event: AlertEvent } {
  if (ok) {
    const oks = prev.consecutiveOks + 1;
    if (prev.status === "down") {
      if (oks >= o.recoverThreshold) {
        return { next: { status: "up", consecutiveFails: 0, consecutiveOks: oks, lastAlertAt: o.now }, event: "recovered" };
      }
      return { next: { ...prev, consecutiveFails: 0, consecutiveOks: oks }, event: null };
    }
    return { next: { ...prev, status: "up", consecutiveFails: 0, consecutiveOks: oks }, event: null };
  }

  const fails = prev.consecutiveFails + 1;
  if (prev.status === "down") {
    const due =
      o.reminderMinutes > 0 &&
      (!prev.lastAlertAt || o.now.getTime() - prev.lastAlertAt.getTime() >= o.reminderMinutes * 60_000);
    return {
      next: { ...prev, consecutiveFails: fails, consecutiveOks: 0, lastAlertAt: due ? o.now : prev.lastAlertAt },
      event: due ? "reminder" : null,
    };
  }
  if (fails >= o.failThreshold) {
    return { next: { status: "down", consecutiveFails: fails, consecutiveOks: 0, lastAlertAt: o.now }, event: "down" };
  }
  return { next: { ...prev, status: "pending", consecutiveFails: fails, consecutiveOks: 0 }, event: null };
}
