import nodemailer, { type Transporter } from "nodemailer";
import { config } from "../config";

/*
 * SMTP transport for alerts (Office 365: smtp.office365.com:587 with STARTTLS).
 * Same contract as sendOutlook(): recipients in BCC, To = the sender mailbox, throws on failure.
 */
let transport: Transporter | null = null;

function getTransport() {
  const s = config.smtp;
  transport ??= nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    requireTLS: !s.secure,          // never send credentials in clear text
    auth: { user: s.user, pass: s.pass },
    pool: true,
    maxConnections: 2,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return transport;
}

/** Sends; returns the server's acceptance line (e.g. "250 2.0.0 OK <id> [Hostname=...]") for the delivery log. */
export async function sendSmtp(to: string[], subject: string, html: string, highPriority = false, text?: string): Promise<string> {
  const from = config.smtp.from || config.smtp.user;
  const sender = from.match(/<([^>]+)>/)?.[1] ?? from;
  const info = await getTransport().sendMail({
    from,
    to: sender,
    bcc: to,
    subject,
    html,
    text,
    priority: highPriority ? "high" : "normal",
  });
  const rejected = (info.rejected ?? []).map(String);
  if (rejected.length && !(info.accepted ?? []).length) throw Object.assign(new Error(`all recipients rejected: ${rejected.join(", ")}`), { response: info.response });
  return `${info.response ?? "accepted"}${rejected.length ? ` · rejected: ${rejected.join(", ")}` : ""}`.slice(0, 500);
}

/** Checks the login without sending anything. */
export async function verifySmtp() {
  await getTransport().verify();
}
