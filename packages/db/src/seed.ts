import { fileURLToPath } from "node:url";
import type { Db } from "./index";
import { providers } from "./schema";

export const DEFAULT_PROVIDERS = [
  { id: "cloudflare", name: "Cloudflare", kind: "statuspage", url: "https://www.cloudflarestatus.com/api/v2/summary.json" },
  { id: "google-workspace", name: "Google Workspace", kind: "google", url: "https://www.google.com/appsstatus/dashboard/incidents.json" },
  { id: "google-cloud", name: "Google Cloud", kind: "google", url: "https://status.cloud.google.com/incidents.json" },
  { id: "m365", name: "Microsoft 365 / Outlook", kind: "m365-graph", url: "https://graph.microsoft.com/v1.0/admin/serviceAnnouncement/healthOverviews" },
] as const;

export async function seedProviders(db: Db) {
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
