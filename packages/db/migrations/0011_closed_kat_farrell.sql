CREATE TABLE "news_items" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"rank" integer NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"domain" text,
	"points" integer,
	"comments" integer,
	"comments_url" text,
	"author" text,
	"posted_at" timestamp with time zone,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_hits" (
	"bucket" text NOT NULL,
	"who" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rate_hits_bucket_who_at_idx" ON "rate_hits" USING btree ("bucket","who","at");--> statement-breakpoint
CREATE INDEX "rate_hits_at_idx" ON "rate_hits" USING btree ("at");