CREATE TABLE "check_daily" (
	"monitor_id" uuid NOT NULL,
	"day" date NOT NULL,
	"total" integer NOT NULL,
	"oks" integer NOT NULL,
	"slow" integer DEFAULT 0 NOT NULL,
	"p50_ms" integer,
	"p95_ms" integer,
	"avg_ms" integer,
	"max_ms" integer,
	"codes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"categories" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"first_at" timestamp with time zone,
	"last_at" timestamp with time zone,
	CONSTRAINT "check_daily_monitor_id_day_pk" PRIMARY KEY("monitor_id","day")
);
--> statement-breakpoint
CREATE TABLE "email_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"requested_by" uuid,
	"kind" text NOT NULL,
	"monitor_id" uuid,
	"to" text[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"info" text,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "alert_log" ADD COLUMN "info" text;--> statement-breakpoint
ALTER TABLE "alert_log" ADD COLUMN "requested_by" uuid;--> statement-breakpoint
ALTER TABLE "checks" ADD COLUMN "detail" jsonb;--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "detail" jsonb;--> statement-breakpoint
ALTER TABLE "monitor_state" ADD COLUMN "last_detail" jsonb;--> statement-breakpoint
ALTER TABLE "check_daily" ADD CONSTRAINT "check_daily_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_tests" ADD CONSTRAINT "email_tests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_tests" ADD CONSTRAINT "email_tests_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_tests_status_idx" ON "email_tests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "alert_log_at_idx" ON "alert_log" USING btree ("at");