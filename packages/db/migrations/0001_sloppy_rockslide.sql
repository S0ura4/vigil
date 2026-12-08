CREATE TABLE "cve_watchlist" (
	"term" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cves" (
	"id" text PRIMARY KEY NOT NULL,
	"published" timestamp with time zone,
	"last_modified" timestamp with time zone,
	"vuln_status" text,
	"title" text,
	"description" text DEFAULT '' NOT NULL,
	"cvss_score" real,
	"cvss_severity" text,
	"cvss_version" text,
	"cvss_vector" text,
	"cwes" text[] DEFAULT '{}' NOT NULL,
	"affected" text[] DEFAULT '{}' NOT NULL,
	"references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kev" boolean DEFAULT false NOT NULL,
	"kev_added" date,
	"kev_due" date,
	"kev_action" text,
	"kev_ransomware" text,
	"epss" real,
	"epss_percentile" real,
	"epss_updated" timestamp with time zone,
	"nvd_fetched" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feed_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_intel" (
	"monitor_id" uuid PRIMARY KEY NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_intel" ADD CONSTRAINT "site_intel_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cves_published_idx" ON "cves" USING btree ("published");--> statement-breakpoint
CREATE INDEX "cves_kev_idx" ON "cves" USING btree ("kev");--> statement-breakpoint
CREATE INDEX "cves_epss_updated_idx" ON "cves" USING btree ("epss_updated");