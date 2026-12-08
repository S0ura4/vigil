ALTER TABLE "cves" ADD COLUMN "search" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "cves" ADD COLUMN "watch_terms" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "cves" ADD COLUMN "priority" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cves" ADD COLUMN "sort_date" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "cves_sort_date_idx" ON "cves" USING btree ("sort_date");--> statement-breakpoint
CREATE INDEX "cves_priority_idx" ON "cves" USING btree ("priority","sort_date");--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cves_search_trgm_idx" ON "cves" USING gin ("search" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cves_watch_terms_idx" ON "cves" USING gin ("watch_terms");
