import { and, eq, inArray } from "drizzle-orm";
import { alertLog, groupMembers, monitorGroups, monitors, recipients, providerStatus, users, type Db } from "@vigil/db";
import { config, log, mailEnabled, smtpEnabled, telegramEnabled } from "../config";
import { sendOutlook } from "./graph";
import { sendSmtp } from "./smtp";
import { sendTelegram } from "./telegram";

export type Alert = {
  kind: "down" | "recovered" | "reminder" | "upstream" | "test";
  subject: string;
  html: string;
  telegramText: string;
  monitorId?: string;
  highPriority?: boolean;
  /** Force Telegram even if Outlook succeeds (e.g. Microsoft itself is degraded). */
  alsoTelegram?: boolean;
};

/**
 * Who gets an alert.
 *  - Site alerts: the site OWNER's active recipients (each user keeps their own list).
 *    Explicit recipient-group routing on a monitor still wins when it exists.
 *  - Everything else (upstream outages, tests) and sites with no owner: admins' recipients.
 */
export async function recipientsFor(db: Db, monitorId?: string): Promise<string[]> {
  if (monitorId) {
    const groups = await db.select({ g: monitorGroups.groupId }).from(monitorGroups).where(eq(monitorGroups.monitorId, monitorId));
    if (groups.length) {
      const rows = await db
        .selectDistinct({ email: recipients.email })
        .from(groupMembers)
        .innerJoin(recipients, eq(recipients.id, groupMembers.recipientId))
        .where(and(inArray(groupMembers.groupId, groups.map((x) => x.g)), eq(recipients.active, true)));
      return rows.map((r) => r.email);
    }
    const [m] = await db.select({ owner: monitors.ownerId }).from(monitors).where(eq(monitors.id, monitorId));
    if (m?.owner) {
      const rows = await db.selectDistinct({ email: recipients.email }).from(recipients)
        .where(and(eq(recipients.ownerId, m.owner), eq(recipients.active, true)));
      return rows.map((r) => r.email);
    }
  }
  const rows = await db.selectDistinct({ email: recipients.email }).from(recipients)
    .innerJoin(users, eq(users.id, recipients.ownerId))
    .where(and(eq(recipients.active, true), eq(users.role, "admin")));
  return rows.map((r) => r.email);
}

async function microsoftDegraded(db: Db): Promise<boolean> {
  const [row] = await db.select().from(providerStatus).where(eq(providerStatus.providerId, "m365"));
  return !!row && ["major", "critical"].includes(row.indicator);
}

async function record(db: Db, a: Alert, channel: string, targets: string[], ok: boolean, error?: string) {
  await db.insert(alertLog).values({ channel, kind: a.kind, subject: a.subject, targets, ok, error, monitorId: a.monitorId });
}

/**
 * Outlook first (one retry) - over SMTP when SMTP_* is set, otherwise Microsoft Graph. Telegram when: Outlook fails, Outlook isn't configured,
 * Microsoft 365 is degraded, or the alert explicitly asks for it.
 */
export async function dispatch(db: Db, a: Alert): Promise<void> {
  let outlookOk = false;
  const to = await recipientsFor(db, a.monitorId);

  if (mailEnabled() && to.length) {
    const send = smtpEnabled() ? sendSmtp : sendOutlook;
    for (let attempt = 1; attempt <= 2 && !outlookOk; attempt++) {
      try {
        await send(to, a.subject, a.html, a.highPriority);
        outlookOk = true;
        await record(db, a, "outlook", to, true);
      } catch (e) {
        const msg = (e as Error).message;
        log("notify", `outlook attempt ${attempt} failed`, msg);
        if (attempt === 2) await record(db, a, "outlook", to, false, msg);
        else await new Promise((r) => setTimeout(r, 3_000));
      }
    }
  } else if (!to.length) {
    log("notify", "no active recipients configured");
  }

  const needTelegram = !outlookOk || a.alsoTelegram || (await microsoftDegraded(db));
  if (needTelegram && telegramEnabled()) {
    try {
      const prefix = outlookOk ? "" : "⚠️ Outlook delivery failed — Telegram fallback\n\n";
      await sendTelegram(prefix + a.telegramText);
      await record(db, a, "telegram", [config.telegram.chatId], true);
    } catch (e) {
      await record(db, a, "telegram", [config.telegram.chatId], false, (e as Error).message);
      log("notify", "telegram failed", (e as Error).message);
    }
  } else if (needTelegram && !outlookOk) {
    log("notify", "ALERT NOT DELIVERED (no working channel)", a.subject);
  }
}
