import { sql } from "drizzle-orm";
import { getSql, type Db } from "@vigil/db";
import { buildSampleEmail, type AlertKind, type EmailCheck } from "@vigil/db/email";
import { pickMeme } from "@vigil/db/memes";
import type { CheckDetail } from "@vigil/db/explain";
import { config, log } from "../config";
import { dispatch } from "./dispatch";

type Row = { id: string; kind: AlertKind; monitor_id: string | null; to: string[]; requested_by: string | null };
type Fail = { category: EmailCheck["category"]; status_code: number | null; latency_ms: number; error: string | null; detail: CheckDetail | null };

/** Sends queued test emails (from the Alerts page) through the real template and the real delivery path. */
export async function processEmailTests(db: Db) {
  const q = getSql();
  const rows = await q<Row[]>`
    UPDATE email_tests SET status = 'sending'
    WHERE id IN (SELECT id FROM email_tests WHERE status = 'pending' ORDER BY created_at LIMIT 5 FOR UPDATE SKIP LOCKED)
    RETURNING id, kind, monitor_id, "to", requested_by`;
  for (const t of rows) {
    try {
      const [m] = t.monitor_id ? await q<Array<{ id: string; name: string; url: string; timeout_ms: number }>>`SELECT id, name, url, timeout_ms FROM monitors WHERE id = ${t.monitor_id}` : [];
      const [f] = m ? await q<Fail[]>`SELECT category, status_code, latency_ms, error, detail FROM checks WHERE monitor_id = ${m.id} AND NOT ok ORDER BY checked_at DESC LIMIT 1` : [];
      const mail = buildSampleEmail({
        kind: t.kind,
        monitor: m ? { id: m.id, name: m.name, url: m.url, timeoutMs: m.timeout_ms } : null,
        lastFailure: f ? { category: f.category, statusCode: f.status_code, latencyMs: f.latency_ms, error: f.error, detail: f.detail } : null,
        baseUrl: config.publicBaseUrl,
        tz: config.alertTz,
        meme: await pickMeme(t.kind),
      });
      const res = await dispatch(db, {
        kind: "test", subject: mail.subject, html: mail.html, text: mail.text, telegramText: mail.telegram,
        to: t.to, emailOnly: true, requestedBy: t.requested_by ?? undefined, monitorId: m?.id,
      });
      await db.execute(sql`UPDATE email_tests SET status = ${res.ok ? "sent" : "failed"}, error = ${res.error ?? null}, info = ${res.info ?? null}, sent_at = now() WHERE id = ${t.id}`);
      log("test-email", `${t.kind} -> ${t.to.join(", ")}: ${res.ok ? "sent" : `FAILED ${res.error}`}`);
    } catch (e) {
      await db.execute(sql`UPDATE email_tests SET status = 'failed', error = ${(e as Error).message}, sent_at = now() WHERE id = ${t.id}`);
    }
  }
}
