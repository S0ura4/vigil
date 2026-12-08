import { eq, sql } from "drizzle-orm";
import { checks, incidents, monitors, monitorState, type Db, type Monitor, type MonitorState } from "@vigil/db";
import { runCheck, type CheckResult } from "./check";
import { transition, type AlertEvent } from "./state";
import { config, log } from "./config";
import { dispatch } from "./notify/dispatch";
import { CATEGORY_LABEL, COLORS, emailHtml, fmtDuration } from "./notify/templates";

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
      latencyMs: r.latencyMs, finalUrl: r.finalUrl, error: r.error,
    });

    const [prev] = await this.db.select().from(monitorState).where(eq(monitorState.monitorId, m.id));
    const base = prev ?? ({ status: "unknown", consecutiveFails: 0, consecutiveOks: 0, lastAlertAt: null, openIncidentId: null, lastChangeAt: null } as Partial<MonitorState>);

    const { next, event } = transition(
      { status: base.status!, consecutiveFails: base.consecutiveFails!, consecutiveOks: base.consecutiveOks!, lastAlertAt: base.lastAlertAt ?? null },
      r.ok,
      { failThreshold: config.failThreshold, recoverThreshold: config.recoverThreshold, reminderMinutes: config.reminderMinutes, now },
    );

    let openIncidentId = base.openIncidentId ?? null;
    let incidentStart: Date | null = null;
    if (event === "down") {
      // Back-date the incident to the first failed check of this streak.
      incidentStart = new Date(now.getTime() - (config.failThreshold - 1) * m.intervalSec * 1000);
      const [inc] = await this.db
        .insert(incidents)
        .values({ monitorId: m.id, startedAt: incidentStart, category: r.category, statusCode: r.statusCode, error: r.error })
        .returning({ id: incidents.id });
      openIncidentId = inc.id;
    } else if (event === "recovered" && openIncidentId) {
      const [inc] = await this.db.update(incidents).set({ endedAt: now }).where(eq(incidents.id, openIncidentId)).returning({ startedAt: incidents.startedAt });
      incidentStart = inc?.startedAt ?? null;
      openIncidentId = null;
    } else if (openIncidentId && event === "reminder") {
      const [inc] = await this.db.select({ startedAt: incidents.startedAt }).from(incidents).where(eq(incidents.id, openIncidentId));
      incidentStart = inc?.startedAt ?? null;
    }

    const statusChanged = next.status !== base.status;
    const values = {
      status: next.status, category: r.category, consecutiveFails: next.consecutiveFails, consecutiveOks: next.consecutiveOks,
      lastCheckedAt: now, lastAlertAt: next.lastAlertAt, lastStatusCode: r.statusCode, lastLatencyMs: r.latencyMs,
      lastError: r.error, openIncidentId, ...(statusChanged ? { lastChangeAt: now } : {}),
    };
    await this.db.insert(monitorState).values({ monitorId: m.id, ...values }).onConflictDoUpdate({ target: monitorState.monitorId, set: values });

    if (event) {
      log("alert", `${event} ${m.name}`, { code: r.statusCode, category: r.category });
      await this.alert(m, r, event, incidentStart, now);
    }
  }

  private async alert(m: Monitor, r: CheckResult, event: Exclude<AlertEvent, null>, since: Date | null, now: Date) {
    const host = safeHost(m.url);
    const what = r.statusCode ? `${r.statusCode} ${CATEGORY_LABEL[r.category]}` : CATEGORY_LABEL[r.category];
    const duration = since ? fmtDuration(now.getTime() - since.getTime()) : "";
    const subject =
      event === "down" ? `[DOWN] ${host} — ${what}`
      : event === "recovered" ? `[RECOVERED] ${host} — down ${duration}`
      : `[STILL DOWN] ${host} — ${duration}, ${what}`;

    const rows: Array<[string, string]> = [
      ["Monitor", m.name],
      ["URL", m.url],
      ["Detected", now.toUTCString()],
      ...(since ? [["Down since", since.toUTCString()] as [string, string]] : []),
      ...(duration ? [["Duration", duration] as [string, string]] : []),
      ["Category", CATEGORY_LABEL[r.category]],
      ["Status code", r.statusCode ? String(r.statusCode) : "—"],
      ["Response time", `${r.latencyMs} ms`],
      ...(r.error ? [["Error", r.error] as [string, string]] : []),
    ];
    const badge = event === "down" ? "DOWN" : event === "recovered" ? "RECOVERED" : "STILL DOWN";
    await dispatch(this.db, {
      kind: event,
      monitorId: m.id,
      subject,
      highPriority: event === "down",
      html: emailHtml({ accent: COLORS[event], badge, title: host, rows, link: `${config.publicBaseUrl}/monitors/${m.id}` }),
      telegramText: `<b>${badge}</b> ${host}\n${what}${duration ? `\nDuration: ${duration}` : ""}${r.error ? `\n<code>${r.error.slice(0, 200).replace(/[<>&]/g, "")}</code>` : ""}`,
    });
  }

  async prune() {
    await this.db.execute(sql`DELETE FROM checks WHERE checked_at < now() - make_interval(days => ${config.rawRetentionDays})`);
  }
}

function safeHost(u: string) {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
}
