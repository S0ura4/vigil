import {
  pgTable, pgEnum, uuid, text, integer, boolean, timestamp, jsonb, bigserial, index, uniqueIndex, primaryKey, real, date,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/** Lifecycle state of a monitor (drives alerting). */
export const monitorStatus = pgEnum("monitor_status", ["unknown", "up", "pending", "down", "paused"]);

/** Why a check looked the way it did (drives the Categories board). */
export const checkCategory = pgEnum("check_category", [
  "healthy",       // expected code, under slow threshold
  "slow",          // expected code, over slow threshold
  "client_error",  // 4xx not in expected list
  "server_error",  // 5xx not in expected list
  "cf_edge",       // Cloudflare 520-526/530: edge could not reach origin
  "timeout",       // no response within timeout
  "dns",           // name did not resolve
  "connection",    // refused / reset / unreachable
  "tls",           // handshake / certificate failure
  "unexpected",    // anything else (e.g. 1xx, or 2xx not in expected list)
  "not_found",     // 404 / 410: the page moved or was removed
  "forbidden",     // 403: refused (firewall, permissions)
  "bot_challenge", // 403/429/503 bot-protection page (e.g. Cloudflare "Just a moment...")
  "auth_required", // 401 / 407: behind a login
  "rate_limited",  // 429: too many requests
  "unavailable",   // 503: overloaded or in maintenance
]);

export const monitors = pgTable("monitors", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  method: text("method").notNull().default("GET"),            // GET | HEAD
  intervalSec: integer("interval_sec").notNull().default(30),
  timeoutMs: integer("timeout_ms").notNull().default(10_000),
  expectedCodes: text("expected_codes").notNull().default("200-399"), // e.g. "200-399,401"
  slowMs: integer("slow_ms").notNull().default(2_000),
  keyword: text("keyword"),                                    // optional: body must contain
  tags: text("tags").array().notNull().default([]),
  paused: boolean("paused").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Who added it. Private to the owner (+ people it is shared with); admins see all. Deleted owner -> null -> admin takes over.
  ownerId: uuid("owner_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  // Normalised URL (see urlkey.ts). Unique: the same site can't be monitored twice, even under a race.
  urlKey: text("url_key"),
}, (t) => [index("monitors_owner_idx").on(t.ownerId), uniqueIndex("monitors_url_key_idx").on(t.urlKey)]);

export const monitorState = pgTable("monitor_state", {
  monitorId: uuid("monitor_id").primaryKey().references(() => monitors.id, { onDelete: "cascade" }),
  status: monitorStatus("status").notNull().default("unknown"),
  category: checkCategory("category"),
  consecutiveFails: integer("consecutive_fails").notNull().default(0),
  consecutiveOks: integer("consecutive_oks").notNull().default(0),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  lastChangeAt: timestamp("last_change_at", { withTimezone: true }),
  lastAlertAt: timestamp("last_alert_at", { withTimezone: true }),
  lastStatusCode: integer("last_status_code"),
  lastLatencyMs: integer("last_latency_ms"),
  lastError: text("last_error"),
  lastDetail: jsonb("last_detail"),
  // While a site stays down Vigil checks it less often (see apps/worker/src/backoff.ts).
  backoffSec: integer("backoff_sec"),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
  openIncidentId: uuid("open_incident_id"),
});

export const checks = pgTable("checks", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  ok: boolean("ok").notNull(),
  category: checkCategory("category").notNull(),
  statusCode: integer("status_code"),
  latencyMs: integer("latency_ms").notNull(),
  finalUrl: text("final_url"),
  error: text("error"),
  detail: jsonb("detail"),                 // failures only: status text, server, page title/excerpt, network error code
}, (t) => [index("checks_monitor_time_idx").on(t.monitorId, t.checkedAt)]);

export const incidents = pgTable("incidents", {
  id: uuid("id").primaryKey().defaultRandom(),
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  category: checkCategory("category").notNull(),
  statusCode: integer("status_code"),
  error: text("error"),
  detail: jsonb("detail"),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
}, (t) => [index("incidents_monitor_idx").on(t.monitorId, t.startedAt)]);

export const recipients = pgTable("recipients", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  active: boolean("active").notNull().default(true),
  // Each user keeps their own list; their sites alert their list.
  ownerId: uuid("owner_id").references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("recipients_owner_email_idx").on(t.ownerId, t.email)]);

export const recipientGroups = pgTable("recipient_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
});

export const groupMembers = pgTable("group_members", {
  groupId: uuid("group_id").notNull().references(() => recipientGroups.id, { onDelete: "cascade" }),
  recipientId: uuid("recipient_id").notNull().references(() => recipients.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.groupId, t.recipientId] })]);

/** Routing. A monitor with no rows here alerts every active recipient. */
export const monitorGroups = pgTable("monitor_groups", {
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => recipientGroups.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.monitorId, t.groupId] })]);

export const alertLog = pgTable("alert_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  channel: text("channel").notNull(),       // outlook | telegram
  kind: text("kind").notNull(),             // down | recovered | reminder | upstream | test
  subject: text("subject").notNull(),
  targets: text("targets").array().notNull().default([]),
  ok: boolean("ok").notNull(),
  error: text("error"),
  info: text("info"),                      // mail server response on success, e.g. "250 2.0.0 OK"
  requestedBy: uuid("requested_by"),       // set for manual test sends
  monitorId: uuid("monitor_id"),
}, (t) => [index("alert_log_at_idx").on(t.at)]);

/** Upstream providers: Cloudflare, Google Workspace, Google Cloud, Microsoft 365. */
export const providers = pgTable("providers", {
  id: text("id").primaryKey(),              // cloudflare | google-workspace | google-cloud | digitalocean | microsoft
  name: text("name").notNull(),
  kind: text("kind").notNull(),             // statuspage | google | ms-public
  url: text("url").notNull(),
  enabled: boolean("enabled").notNull().default(true),
});

export const providerStatus = pgTable("provider_status", {
  providerId: text("provider_id").primaryKey().references(() => providers.id, { onDelete: "cascade" }),
  indicator: text("indicator").notNull().default("unknown"), // none | minor | major | critical | unknown
  description: text("description"),
  activeIncidents: jsonb("active_incidents").$type<UpstreamIncident[]>().notNull().default([]),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  changedAt: timestamp("changed_at", { withTimezone: true }),
  error: text("error"),
});

export type UpstreamIncident = { title: string; impact: string; url?: string; startedAt?: string; component?: string };
export type Monitor = typeof monitors.$inferSelect;
export type MonitorState = typeof monitorState.$inferSelect;
export type Check = typeof checks.$inferSelect;
export type CheckCategory = (typeof checkCategory.enumValues)[number];
export type MonitorStatus = (typeof monitorStatus.enumValues)[number];

// ---------------------------------------------------------------- Security (CVE feed)

export type CveReference = { url: string; source?: string; tags?: string[] };

/** One row per CVE. Filled from NVD 2.0 (full record), CISA KEV (exploited-in-the-wild) and FIRST EPSS (exploit odds). */
export const cves = pgTable("cves", {
  id: text("id").primaryKey(),                                  // CVE-2026-12345
  published: timestamp("published", { withTimezone: true }),
  lastModified: timestamp("last_modified", { withTimezone: true }),
  vulnStatus: text("vuln_status"),                              // Analyzed | Awaiting Analysis | ...
  title: text("title"),                                         // KEV vulnerabilityName when known
  description: text("description").notNull().default(""),
  cvssScore: real("cvss_score"),
  cvssSeverity: text("cvss_severity"),                          // CRITICAL | HIGH | MEDIUM | LOW | NONE
  cvssVersion: text("cvss_version"),
  cvssVector: text("cvss_vector"),
  cwes: text("cwes").array().notNull().default([]),
  affected: text("affected").array().notNull().default([]),     // "vendor product" pairs from CPE + KEV
  references: jsonb("references").$type<CveReference[]>().notNull().default([]),
  kev: boolean("kev").notNull().default(false),
  kevAdded: date("kev_added", { mode: "string" }),
  kevDue: date("kev_due", { mode: "string" }),
  kevAction: text("kev_action"),
  kevRansomware: text("kev_ransomware"),                        // Known | Unknown
  epss: real("epss"),
  epssPercentile: real("epss_percentile"),
  epssUpdated: timestamp("epss_updated", { withTimezone: true }),
  nvdFetched: boolean("nvd_fetched").notNull().default(false), // false = only KEV data so far
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  // Precomputed by refreshCveFlags() after every sync / watchlist change, so pages never run regexes per request.
  search: text("search").notNull().default(""),                  // lowercase id + title + description + affected + cwes (trigram-indexed)
  watchTerms: text("watch_terms").array().notNull().default([]), // watchlist terms this CVE matches
  priority: boolean("priority").notNull().default(false),        // watched AND (KEV OR CVSS>=9 OR EPSS>=0.1)
  sortDate: timestamp("sort_date", { withTimezone: true }),      // coalesce(published, kev_added)
}, (t) => [
  index("cves_published_idx").on(t.published),
  index("cves_kev_idx").on(t.kev),
  index("cves_epss_updated_idx").on(t.epssUpdated),
  // Index order matches the list queries (DESC NULLS LAST), so "newest 15" is an index walk, not a sort of every row.
  index("cves_sort_date_idx").on(t.sortDate.desc().nullsLast()),
  index("cves_priority_idx").on(t.priority, t.sortDate),
  index("cves_foryou_idx").on(t.priority.desc(), t.sortDate.desc().nullsLast()).where(sql`cardinality(${t.watchTerms}) > 0`),
  index("cves_kev_added_idx").on(t.kevAdded.desc().nullsLast()).where(sql`${t.kev}`),
]);

/** Words to watch (your stack). A CVE matches when a term appears as a word in its id / description / affected list. */
export const cveWatchlist = pgTable("cve_watchlist", {
  term: text("term").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Small key/value store for feed cursors and last-sync info. */
export const feedState = pgTable("feed_state", {
  key: text("key").primaryKey(),
  value: text("value"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------- Site intel ("Extras" on a monitor)

export const siteIntel = pgTable("site_intel", {
  monitorId: uuid("monitor_id").primaryKey().references(() => monitors.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  error: text("error"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Cve = typeof cves.$inferSelect;

// ---------------------------------------------------------------- Users / account types

/**
 * admin  = everything, including managing users
 * editor = add/edit monitors, recipients, CVE watchlist and fetches
 * viewer = read-only
 */
export const userRole = pgEnum("user_role", ["admin", "editor", "viewer"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),          // stored lowercase
  name: text("name"),
  passwordHash: text("password_hash").notNull(),          // scrypt$N$r$p$salt$hash
  role: userRole("role").notNull().default("viewer"),
  disabled: boolean("disabled").notNull().default(false),
  sessionVersion: integer("session_version").notNull().default(1), // bump to sign the user out everywhere
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  notificationsSeenAt: timestamp("notifications_seen_at", { withTimezone: true }),
});

export type User = typeof users.$inferSelect;
export type UserRole = (typeof userRole.enumValues)[number];

/** A site shared with another user. can_edit lets an editor-role user change it (viewers stay read-only). */
export const monitorShares = pgTable("monitor_shares", {
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  canEdit: boolean("can_edit").notNull().default(false),
  // Co-owner: this user added the same site themselves; it's theirs too (alerts go to their list as well).
  coOwner: boolean("co_owner").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.monitorId, t.userId] }), index("monitor_shares_user_idx").on(t.userId)]);

// Per-site opt-out: this address gets no alerts for this site (everyone else's sites are unaffected).
// Keyed by lower-cased email so it holds whichever owner's list the address is on.
export const monitorRecipientMutes = pgTable("monitor_recipient_mutes", {
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  mutedBy: uuid("muted_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.monitorId, t.email] })]);

/**
 * One row per site per UTC day, rolled up from raw checks before they are deleted (raw is kept ~48h).
 * Kept HISTORY_RETENTION_DAYS (default 90).
 */
export const checkDaily = pgTable("check_daily", {
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  total: integer("total").notNull(),
  oks: integer("oks").notNull(),
  slow: integer("slow").notNull().default(0),
  p50Ms: integer("p50_ms"),
  p95Ms: integer("p95_ms"),
  avgMs: integer("avg_ms"),
  maxMs: integer("max_ms"),
  codes: jsonb("codes").notNull().default({}),            // {"200": 2810, "502": 6, "timeout": 1}
  categories: jsonb("categories").notNull().default({}),  // {"healthy": 2790, "slow": 20, ...}
  errors: jsonb("errors").notNull().default([]),          // top 5: [{error, n, last}]
  firstAt: timestamp("first_at", { withTimezone: true }),
  lastAt: timestamp("last_at", { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.monitorId, t.day] })]);

/** Manual "send a test email" requests from the web app; the worker (which holds the mail credentials) sends them. */
export const emailTests = pgTable("email_tests", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),                 // down | recovered | reminder
  monitorId: uuid("monitor_id").references(() => monitors.id, { onDelete: "set null" }),
  to: text("to").array().notNull(),
  status: text("status").notNull().default("pending"),   // pending | sending | sent | failed
  error: text("error"),
  info: text("info"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
}, (t) => [index("email_tests_status_idx").on(t.status, t.createdAt)]);

/** Per-user Overview layout: pinned sites, in the order the user dragged them. */
export const monitorPins = pgTable("monitor_pins", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.monitorId] })]);

// Rate limiting for public (signed-out) endpoints. `who` is a salted hash, never a raw IP.
export const rateHits = pgTable("rate_hits", {
  bucket: text("bucket").notNull(),
  who: text("who").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("rate_hits_bucket_who_at_idx").on(t.bucket, t.who, t.at), index("rate_hits_at_idx").on(t.at)]);

// Latest tech news for the public blog page. Replaced as a batch once a day (Hacker News, with fallbacks).
export const newsItems = pgTable("news_items", {
  id: text("id").primaryKey(),               // "hn:123", "lobsters:abc"
  source: text("source").notNull(),          // hackernews | lobsters
  rank: integer("rank").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  domain: text("domain"),
  points: integer("points"),
  comments: integer("comments"),
  commentsUrl: text("comments_url"),
  author: text("author"),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------- Server agents (read-only checkups from inside a server)

/** One connected server. The agent calls out to Vigil; only hashes of its token and one-time code are stored. */
export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").unique(),                 // null until the install command has been run
  enrollHash: text("enroll_hash").unique(),               // one-time code, cleared when used
  enrollExpiresAt: timestamp("enroll_expires_at", { withTimezone: true }),
  createdBy: uuid("created_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  hostname: text("hostname"),
  version: text("version"),
  sites: jsonb("sites").notNull().default([]),            // sites found in its nginx config: [{host, ports, php}]
  server: jsonb("server"),                                // latest load / memory / disk
  // Second checker: needs both the admin's choice here (one server at most) and "checker on" on the server itself.
  checker: boolean("checker").notNull().default(false),
  checkerReady: boolean("checker_ready").notNull().default(false),
});

/** Latest look at a failing site from the second checker's location. See apps/worker/src/second.ts. */
export const secondChecks = pgTable("second_checks", {
  monitorId: uuid("monitor_id").primaryKey().references(() => monitors.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => agents.id, { onDelete: "cascade" }),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  statusCode: integer("status_code"),
  latencyMs: integer("latency_ms"),
  error: text("error"),
  skipped: text("skipped"),                               // why it can't judge this site (e.g. runs on the same server)
  fails: integer("fails").notNull().default(0),           // failed looks in a row
});

/** Which server a monitored site runs on. An agent may only report on sites linked to it. */
export const agentLinks = pgTable("agent_links", {
  monitorId: uuid("monitor_id").primaryKey().references(() => monitors.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  host: text("host").notNull(),
  checkupAt: timestamp("checkup_at", { withTimezone: true }), // someone pressed "Run checkup"; cleared by the report
}, (t) => [index("agent_links_agent_idx").on(t.agentId)]);

/** Checkup results. auto = one row per site, replaced every few minutes; checkup / down are kept 30 days. */
export const agentReports = pgTable("agent_reports", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  monitorId: uuid("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),                           // auto | checkup | down
  incidentId: uuid("incident_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  // What Vigil saw from outside at that moment, to compare with the view from inside.
  status: text("status"),
  category: text("category"),
  latencyMs: integer("latency_ms"),
  data: jsonb("data").notNull(),
}, (t) => [
  index("agent_reports_monitor_idx").on(t.monitorId, t.at),
  uniqueIndex("agent_reports_auto_idx").on(t.monitorId).where(sql`${t.kind} = 'auto'`),
  uniqueIndex("agent_reports_incident_idx").on(t.incidentId).where(sql`${t.kind} = 'down'`),
]);
