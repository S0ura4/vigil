CREATE TABLE "second_checks" (
	"monitor_id" uuid PRIMARY KEY NOT NULL,
	"agent_id" uuid,
	"checked_at" timestamp with time zone NOT NULL,
	"status_code" integer,
	"latency_ms" integer,
	"error" text,
	"skipped" text,
	"fails" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "checker" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "checker_ready" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "second_checks" ADD CONSTRAINT "second_checks_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "second_checks" ADD CONSTRAINT "second_checks_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;