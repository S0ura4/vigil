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
  reminderMinutes: num("REMINDER_MINUTES", 30),
  upstreamPollSeconds: num("UPSTREAM_POLL_SECONDS", 90),
  rawRetentionDays: num("RAW_RETENTION_DAYS", 7),
  heartbeatUrl: str("HEARTBEAT_URL"),
  publicBaseUrl: str("PUBLIC_BASE_URL") || "http://localhost:3000",
  graph: {
    tenantId: str("GRAPH_TENANT_ID"),
    clientId: str("GRAPH_CLIENT_ID"),
    clientSecret: str("GRAPH_CLIENT_SECRET"),
    sender: str("GRAPH_SENDER"),
    serviceHealth: str("M365_SERVICE_HEALTH") === "true",
  },
  telegram: {
    token: str("TELEGRAM_BOT_TOKEN"),
    chatId: str("TELEGRAM_CHAT_ID"),
  },
};

export const graphEnabled = () =>
  Boolean(config.graph.tenantId && config.graph.clientId && config.graph.clientSecret && config.graph.sender);
export const telegramEnabled = () => Boolean(config.telegram.token && config.telegram.chatId);

export const log = (scope: string, msg: string, extra?: unknown) =>
  console.log(`${new Date().toISOString()} [${scope}] ${msg}${extra === undefined ? "" : " " + JSON.stringify(extra)}`);
