CREATE TYPE "public"."user_role" AS ENUM('admin', 'editor', 'viewer');--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"name" text,
	"password_hash" text NOT NULL,
	"role" "user_role" DEFAULT 'viewer' NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
DROP INDEX "cves_sort_date_idx";--> statement-breakpoint
CREATE INDEX "cves_foryou_idx" ON "cves" USING btree ("priority" DESC NULLS LAST,"sort_date" DESC NULLS LAST) WHERE cardinality("cves"."watch_terms") > 0;--> statement-breakpoint
CREATE INDEX "cves_kev_added_idx" ON "cves" USING btree ("kev_added" DESC NULLS LAST) WHERE "cves"."kev";--> statement-breakpoint
CREATE INDEX "cves_sort_date_idx" ON "cves" USING btree ("sort_date" DESC NULLS LAST);