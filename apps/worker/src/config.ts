const num = (k: string, d: number) => {
  const v = process.env[k];
  const n = v === undefined || v === "" ? d : Number(v);
  if (!Number.isFinite(n)) throw new Error(`${k} must be a number`);
  return n;
};
const str = (k: string) => (process.env[k] ?? "").trim();

export const config = {
  concurrency: num("CHECK_CONCURRENCY", 50),
  failThreshold: num("FAIL_THRESHOLD", 3),
  recoverThreshold: num("RECOVER_THRESHOLD", 2),
  alertAfterMinutes: num("ALERT_AFTER_MINUTES", 15), // email only once a site has been down this long
  reminderMinutes: num("REMINDER_MINUTES", 30),
  upstreamPollSeconds: num("UPSTREAM_POLL_SECONDS", 90),
  // Raw checks are rolled up into one row per site per day, then deleted. 48h keeps "last 24h" views complete.
  rawRetentionHours: num("RAW_RETENTION_HOURS", 48),
  historyDays: num("HISTORY_RETENTION_DAYS", 90),   // daily rollups + closed incidents
  logDays: num("LOG_RETENTION_DAYS", 90),            // alert delivery log
  alertTz: str("ALERT_TZ") || "UTC",
  heartbeatUrl: str("HEARTBEAT_URL"),
  publicBaseUrl: str("PUBLIC_BASE_URL") || "http://localhost:3000",
  graph: {
    tenantId: str("GRAPH_TENANT_ID"),
    clientId: str("GRAPH_CLIENT_ID"),
    clientSecret: str("GRAPH_CLIENT_SECRET"),
    sender: str("GRAPH_SENDER"),
    serviceHealth: str("M365_SERVICE_HEALTH") === "true",
  },
  /** Plain SMTP (e.g. smtp.office365.com:587 STARTTLS). Preferred over Graph when set. */
  smtp: {
    host: str("SMTP_HOST"),
    port: num("SMTP_PORT", 587),
    secure: str("SMTP_SECURE") === "true", // true = implicit TLS (465); false = STARTTLS (587)
    user: str("SMTP_USER"),
    pass: process.env.SMTP_PASS ?? "",
    from: str("SMTP_FROM"),
  },
  telegram: {
    token: str("TELEGRAM_BOT_TOKEN"),
    chatId: str("TELEGRAM_CHAT_ID"),
  },
};

export const graphEnabled = () =>
  Boolean(config.graph.tenantId && config.graph.clientId && config.graph.clientSecret && config.graph.sender);
export const smtpEnabled = () => Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);
/** Any email channel available (SMTP or Graph). */
export const mailEnabled = () => smtpEnabled() || graphEnabled();
export const mailSender = () => (smtpEnabled() ? config.smtp.from || config.smtp.user : config.graph.sender);
export const telegramEnabled = () => Boolean(config.telegram.token && config.telegram.chatId);

export const log = (scope: string, msg: string, extra?: unknown) =>
  console.log(`${new Date().toISOString()} [${scope}] ${msg}${extra === undefined ? "" : " " + JSON.stringify(extra)}`);
