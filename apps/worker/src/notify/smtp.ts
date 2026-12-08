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

export async function sendSmtp(to: string[], subject: string, html: string, highPriority = false): Promise<void> {
  const from = config.smtp.from || config.smtp.user;
  const sender = from.match(/<([^>]+)>/)?.[1] ?? from;
  await getTransport().sendMail({
    from,
    to: sender,
    bcc: to,
    subject,
    html,
    priority: highPriority ? "high" : "normal",
  });
}

/** Checks the login without sending anything. */
export async function verifySmtp() {
  await getTransport().verify();
}
