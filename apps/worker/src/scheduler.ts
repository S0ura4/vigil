import { backoffSec } from "./backoff";
import { pickMeme } from "@vigil/db/memes";
import { and, desc, eq } from "drizzle-orm";
import { agents, checks, incidents, monitors, monitorState, secondChecks, type Db, type Monitor, type MonitorState } from "@vigil/db";
import { runCheck, type CheckResult } from "./check";
import { transition, type Notice } from "./state";
import { opinion, type Opinion } from "./second";
import { config, log } from "./config";
import { dispatch } from "./notify/dispatch";
import { buildAlertEmail, type EmailCheck } from "@vigil/db/email";
import type { CheckDetail } from "@vigil/db/explain";

type Slot = { monitor: Monitor; nextAt: number };

export class Scheduler {
  private slots = new Map<string, Slot>();
  private inflight = new Set<string>();
  private running = 0;

  constructor(private db: Db) {}

  /** Sync the in-memory schedule with the DB (new / edited / paused / deleted monitors). */
  async reload() {
    const rows = await this.db.select().from(monitors).where(eq(monitors.paused, false));
    const seen = new Set<string>();
    for (const m of rows) {
      seen.add(m.id);
      const slot = this.slots.get(m.id);
      if (slot) slot.monitor = m;
      // Jitter first run across the interval so checks don't all fire on the same second.
      else this.slots.set(m.id, { monitor: m, nextAt: Date.now() + Math.random() * Math.min(m.intervalSec, 30) * 1000 });
    }
    for (const id of this.slots.keys()) if (!seen.has(id)) this.slots.delete(id);
  }

  tick() {
    const now = Date.now();
    for (const slot of this.slots.values()) {
      if (slot.nextAt > now || this.inflight.has(slot.monitor.id) || this.running >= config.concurrency) continue;
      slot.nextAt = now + slot.monitor.intervalSec * 1000;
      this.inflight.add(slot.monitor.id);
      this.running++;
      this.execute(slot.monitor)
        .catch((e) => log("check", `${slot.monitor.name} pipeline error`, (e as Error).message))
        .finally(() => {
          this.inflight.delete(slot.monitor.id);
          this.running--;
        });
    }
  }

  private async execute(m: Monitor) {
    const r = await runCheck(m);
    const now = new Date();
    await this.db.insert(checks).values({
      monitorId: m.id, checkedAt: now, ok: r.ok, category: r.category, statusCode: r.statusCode,
      latencyMs: r.latencyMs, finalUrl: r.finalUrl, error: r.error, detail: r.ok ? null : r.detail,
    });

    const [prev] = await this.db.select().from(monitorState).where(eq(monitorState.monitorId, m.id));
    const base = prev ?? ({ status: "unknown", consecutiveFails: 0, consecutiveOks: 0, lastAlertAt: null, openIncidentId: null, lastChangeAt: null } as Partial<MonitorState>);

    let openIncidentId = base.openIncidentId ?? null;
    let incidentStart: Date | null = null;
    if (openIncidentId) {
      const [inc] = await this.db.select({ startedAt: incidents.startedAt }).from(incidents).where(eq(incidents.id, openIncidentId));
      incidentStart = inc?.startedAt ?? null;
    }

    const second = r.ok ? "none" : await this.second(m);
    const { next, event, notify } = transition(
      { status: base.status!, consecutiveFails: base.consecutiveFails!, consecutiveOks: base.consecutiveOks!, lastAlertAt: base.lastAlertAt ?? null },
      r.ok,
      { failThreshold: config.failThreshold, recoverThreshold: config.recoverThreshold, alertAfterMinutes: config.alertAfterMinutes, reminderMinutes: config.reminderMinutes, downSince: incidentStart ?? base.lastChangeAt ?? null, now, second },
    );

    let cause: EmailCheck | null = null;
    if (event === "down") {
      // Back-date the incident to the first failed check of this streak.
      incidentStart = new Date(now.getTime() - (config.failThreshold - 1) * m.intervalSec * 1000);
      const [inc] = await this.db
        .insert(incidents)
        .values({ monitorId: m.id, startedAt: incidentStart, category: r.category, statusCode: r.statusCode, error: r.error, detail: r.detail })
        .returning({ id: incidents.id });
      openIncidentId = inc.id;
    } else if (event === "recovered" && openIncidentId) {
      const [inc] = await this.db.update(incidents).set({ endedAt: now }).where(eq(incidents.id, openIncidentId)).returning();
      if (inc) cause = { category: inc.category, statusCode: inc.statusCode, latencyMs: 0, error: inc.error, detail: (inc.detail as CheckDetail | null) ?? null };
      openIncidentId = null;
    }

    // Gentle on struggling servers: check less often while it stays down (normal pace again on recovery).
    let wait = backoffSec({ ok: r.ok, category: r.category, consecutiveFails: next.consecutiveFails, failThreshold: config.failThreshold, intervalSec: m.intervalSec, retryAfter: r.detail?.retryAfter });
    // It works from the other location, so it isn't struggling: keep looking every minute (not when it asked us to slow down).
    if (wait && second === "up" && !["rate_limited", "bot_challenge"].includes(r.category) && !r.detail?.retryAfter) wait = Math.min(wait, Math.max(60, m.intervalSec));
    if (second === "up" && next.consecutiveFails === config.failThreshold) log("second", `${m.name}: ${r.category} from here, but it works from the second location; not marked down`);
    const slot = this.slots.get(m.id);
    let nextAt = Date.now() + (wait ?? m.intervalSec) * 1000;
    // Backoff must not push the first alert past its time: check again when it falls due (unless the server set the pace).
    if (next.status === "down" && !next.lastAlertAt && incidentStart && !r.detail?.retryAfter) {
      const dueAt = incidentStart.getTime() + config.alertAfterMinutes * 60_000;
      nextAt = Math.min(nextAt, Math.max(dueAt, Date.now() + m.intervalSec * 1000));
    }
    if (slot) slot.nextAt = nextAt;
    if (wait && wait !== base.backoffSec) log("backoff", `${m.name}: ${r.category}, next check in ${wait}s`);

    const statusChanged = next.status !== base.status;
    const values = {
      backoffSec: wait, nextCheckAt: new Date(nextAt),
      status: next.status, category: r.category, consecutiveFails: next.consecutiveFails, consecutiveOks: next.consecutiveOks,
      lastCheckedAt: now, lastAlertAt: next.lastAlertAt, lastStatusCode: r.statusCode, lastLatencyMs: r.latencyMs,
      lastError: r.error, lastDetail: r.detail, openIncidentId, ...(statusChanged ? { lastChangeAt: now } : {}),
    };
    await this.db.insert(monitorState).values({ monitorId: m.id, ...values }).onConflictDoUpdate({ target: monitorState.monitorId, set: values });

    if (event) log("state", `${event} ${m.name}${notify ? "" : " (no alert)"}`, { code: r.statusCode, category: r.category });
    if (notify) {
      log("alert", `${notify} ${m.name}`, { code: r.statusCode, category: r.category });
      await this.alert(m, r, notify, incidentStart, now, cause);
    }
  }

  /** Ask the second checker's latest answer. Sites with a keyword rule are decided here alone: it only sees status codes. */
  private async second(m: Monitor): Promise<Opinion> {
    if (m.keyword) return "none";
    const [checker] = await this.db.select({ id: agents.id, seen: agents.lastSeenAt }).from(agents).where(and(eq(agents.checker, true), eq(agents.checkerReady, true))).limit(1);
    if (!checker) return "none";
    const [row] = await this.db.select().from(secondChecks).where(and(eq(secondChecks.monitorId, m.id), eq(secondChecks.agentId, checker.id)));
    return opinion(row ?? null, checker.seen, new Date());
  }

  private async alert(m: Monitor, r: CheckResult, event: Exclude<Notice, null>, since: Date | null, now: Date, cause: EmailCheck | null) {
    const recent = await this.db
      .select({ ok: checks.ok, category: checks.category })
      .from(checks).where(eq(checks.monitorId, m.id)).orderBy(desc(checks.checkedAt)).limit(30);
    const mail = buildAlertEmail({
      kind: event,
      monitor: { id: m.id, name: m.name, url: m.url },
      check: { category: r.category, statusCode: r.statusCode, latencyMs: r.latencyMs, error: r.error, detail: r.detail },
      cause,
      since,
      now,
      recent: recent.reverse(),
      timeoutMs: m.timeoutMs,
      baseUrl: config.publicBaseUrl,
      tz: config.alertTz,
      meme: await pickMeme(event),
    });
    await dispatch(this.db, {
      kind: event,
      monitorId: m.id,
      subject: mail.subject,
      highPriority: event === "down",
      html: mail.html,
      text: mail.text,
      telegramText: mail.telegram,
    });
  }
}
