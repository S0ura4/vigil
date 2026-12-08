import { and, eq, inArray, sql } from "drizzle-orm";
import { alertLog, groupMembers, monitorGroups, monitors, recipients, providerStatus, users, type Db } from "@vigil/db";
import { config, log, mailEnabled, smtpEnabled, telegramEnabled } from "../config";
import { sendOutlook } from "./graph";
import { sendSmtp } from "./smtp";
import { sendTelegram } from "./telegram";

export type Alert = {
  kind: "down" | "recovered" | "reminder" | "upstream" | "test";
  subject: string;
  html: string;
  text?: string;
  /** Explicit recipients (test sends). Skips the normal routing. */
  to?: string[];
  /** Test sends: email only, never fall back to Telegram. */
  emailOnly?: boolean;
  requestedBy?: string;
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
  const all = await baseRecipients(db, monitorId);
  if (!monitorId || !all.length) return all;
  const muted = new Set(((await db.execute(sql`SELECT email FROM monitor_recipient_mutes WHERE monitor_id = ${monitorId}`)) as unknown as Array<{ email: string }>).map((r) => r.email));
  return all.filter((e) => !muted.has(e.toLowerCase()));
}

async function baseRecipients(db: Db, monitorId?: string): Promise<string[]> {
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
    // The owner's list plus every co-owner's list (people who added the same site themselves).
    const rows = (await db.execute(sql`
      SELECT DISTINCT r.email FROM recipients r
      WHERE r.active AND r.owner_id IN (
        SELECT owner_id FROM monitors WHERE id = ${monitorId} AND owner_id IS NOT NULL
        UNION SELECT user_id FROM monitor_shares WHERE monitor_id = ${monitorId} AND co_owner)
    `)) as unknown as Array<{ email: string }>;
    const [m] = await db.select({ owner: monitors.ownerId }).from(monitors).where(eq(monitors.id, monitorId));
    if (m?.owner || rows.length) return rows.map((r) => r.email);
  }
  const rows = await db.selectDistinct({ email: recipients.email }).from(recipients)
    .innerJoin(users, eq(users.id, recipients.ownerId))
    .where(and(eq(recipients.active, true), eq(users.role, "admin")));
  return rows.map((r) => r.email);
}

async function microsoftDegraded(db: Db): Promise<boolean> {
  const [row] = await db.select().from(providerStatus).where(eq(providerStatus.providerId, "microsoft"));
  return !!row && ["major", "critical"].includes(row.indicator);
}

async function record(db: Db, a: Alert, channel: string, targets: string[], ok: boolean, error?: string, info?: string) {
  await db.insert(alertLog).values({ channel, kind: a.kind, subject: a.subject, targets, ok, error, info, monitorId: a.monitorId, requestedBy: a.requestedBy });
}

/** Why a mail server said no, in words, e.g. "SMTP AUTH is turned off for this mailbox in Microsoft 365". */
function mailHint(s: string): string | null {
  if (/5\.7\.139|SmtpClientAuthentication is disabled/i.test(s)) return "SMTP AUTH is turned off for this mailbox in Microsoft 365 (Admin centre > user > Mail > Manage email apps)";
  if (/5\.7\.3|535|EAUTH/i.test(s)) return "login rejected: wrong password, or the account needs MFA / an app password";
  if (/5\.7\.60|SendAsDenied/i.test(s)) return "the From address is not allowed to send as this mailbox";
  if (/5\.2\.2|quota/i.test(s)) return "a mailbox is full";
  if (/5\.1\.[01]|recipient.*(rejected|not found)|all recipients rejected/i.test(s)) return "a recipient address was rejected";
  if (/AADSTS7000215|AADSTS7000222|invalid_client/i.test(s)) return "the Azure app secret is wrong or expired";
  if (/ETIMEDOUT|ECONNECTION|ESOCKET|ECONNREFUSED|ENOTFOUND|EDNS/i.test(s)) return "could not reach the mail server (network, DNS or firewall)";
  if (/\b4\d\d\b|\b4\.\d\.\d/.test(s)) return "temporary failure at the mail server; a retry may work";
  return null;
}

/** Full detail of a mail failure: code, server reply, the SMTP step it failed at, and a hint. */
export function describeMailError(e: unknown): string {
  const x = e as { code?: string; responseCode?: number; response?: string; command?: string; message?: string };
  const head = [x?.code, x?.responseCode].filter(Boolean).join(" ");
  const body = String(x?.response ?? x?.message ?? e).replace(/\s+/g, " ").trim().slice(0, 400);
  const step = x?.command ? ` (at ${x.command})` : "";
  const hint = mailHint(`${head} ${body}`);
  return `${head ? `${head} · ` : ""}${body}${step}${hint ? ` → ${hint}` : ""}`;
}

export type DispatchResult = { ok: boolean; channel: string | null; error?: string; info?: string };

/**
 * Outlook first (one retry) - over SMTP when SMTP_* is set, otherwise Microsoft Graph. Telegram when: Outlook fails, Outlook isn't configured,
 * Microsoft 365 is degraded, or the alert explicitly asks for it.
 */
export async function dispatch(db: Db, a: Alert): Promise<DispatchResult> {
  let outlookOk = false;
  let lastError: string | undefined;
  let lastInfo: string | undefined;
  const to = a.to ?? (await recipientsFor(db, a.monitorId));

  if (mailEnabled() && to.length) {
    for (let attempt = 1; attempt <= 2 && !outlookOk; attempt++) {
      try {
        lastInfo = smtpEnabled()
          ? await sendSmtp(to, a.subject, a.html, a.highPriority, a.text)
          : (await sendOutlook(to, a.subject, a.html, a.highPriority), "202 accepted by Microsoft Graph");
        outlookOk = true;
        await record(db, a, "outlook", to, true, undefined, lastInfo);
      } catch (e) {
        const msg = describeMailError(e);
        lastError = msg;
        log("notify", `outlook attempt ${attempt} failed`, msg);
        if (attempt === 2) await record(db, a, "outlook", to, false, msg);
        else await new Promise((r) => setTimeout(r, 3_000));
      }
    }
  } else if (!to.length) {
    lastError = "no active recipients for this site (add some on the Recipients page)";
    log("notify", "no active recipients configured");
    await record(db, a, "outlook", [], false, lastError);
  } else {
    lastError = "email is not configured (SMTP_* / GRAPH_* missing)";
  }
  if (a.emailOnly) return { ok: outlookOk, channel: outlookOk ? "outlook" : null, error: outlookOk ? undefined : lastError, info: lastInfo };

  const needTelegram = !outlookOk || a.alsoTelegram || (await microsoftDegraded(db));
  if (needTelegram && telegramEnabled()) {
    try {
      const prefix = outlookOk ? "" : "⚠️ Outlook delivery failed — Telegram fallback\n\n";
      await sendTelegram(prefix + a.telegramText);
      await record(db, a, "telegram", [config.telegram.chatId], true);
      return { ok: true, channel: "telegram", info: outlookOk ? lastInfo : `email failed: ${lastError}` };
    } catch (e) {
      await record(db, a, "telegram", [config.telegram.chatId], false, (e as Error).message);
      log("notify", "telegram failed", (e as Error).message);
    }
  } else if (needTelegram && !outlookOk) {
    log("notify", "ALERT NOT DELIVERED (no working channel)", a.subject);
  }
  return { ok: outlookOk, channel: outlookOk ? "outlook" : null, error: outlookOk ? undefined : lastError, info: lastInfo };
}
