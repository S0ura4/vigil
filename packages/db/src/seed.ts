import { fileURLToPath } from "node:url";
import type { Db } from "./index";
import { inArray } from "drizzle-orm";
import { providers } from "./schema";

export const DEFAULT_PROVIDERS = [
  { id: "cloudflare", name: "Cloudflare", kind: "statuspage", url: "https://www.cloudflarestatus.com/api/v2/summary.json" },
  { id: "google-workspace", name: "Google Workspace", kind: "google", url: "https://www.google.com/appsstatus/dashboard/incidents.json" },
  { id: "google-cloud", name: "Google Cloud", kind: "google", url: "https://status.cloud.google.com/incidents.json" },
  { id: "digitalocean", name: "DigitalOcean", kind: "statuspage", url: "https://status.digitalocean.com/api/v2/summary.json" },
  // Public Microsoft status (no login): per-service consumer status (Teams, Outlook.com, OneDrive, Copilot...)
  // plus the tenant-wide Microsoft 365 outage banner. Base URL; the poller reads /m365Consumer and /mac.
  { id: "microsoft", name: "Microsoft (Teams, Outlook, 365)", kind: "ms-public", url: "https://status.cloud.microsoft/api/posts" },
] as const;

/** Providers that were removed; deleted on the next migrate (their status rows cascade). */
export const RETIRED_PROVIDERS = ["m365"]; // Graph service health: needed an Azure app secret, replaced by "microsoft"

export async function seedProviders(db: Db) {
  await db.delete(providers).where(inArray(providers.id, RETIRED_PROVIDERS));
  for (const p of DEFAULT_PROVIDERS) {
    await db.insert(providers).values({ ...p }).onConflictDoNothing();
  }
}

// `npm run seed` entrypoint
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { getDb, getSql } = await import("./index");
  await seedProviders(getDb());
  await getSql().end();
  console.log("[seed] providers ok");
}
