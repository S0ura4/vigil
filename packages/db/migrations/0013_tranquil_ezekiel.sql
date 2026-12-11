CREATE TABLE "agent_links" (
	"monitor_id" uuid PRIMARY KEY NOT NULL,
	"agent_id" uuid NOT NULL,
	"host" text NOT NULL,
	"checkup_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "agent_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"monitor_id" uuid NOT NULL,
	"agent_id" uuid,
	"kind" text NOT NULL,
	"incident_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text,
	"category" text,
	"latency_ms" integer,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"token_hash" text,
	"enroll_hash" text,
	"enroll_expires_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"hostname" text,
	"version" text,
	"sites" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"server" jsonb,
	CONSTRAINT "agents_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "agents_enroll_hash_unique" UNIQUE("enroll_hash")
);
--> statement-breakpoint
ALTER TABLE "agent_links" ADD CONSTRAINT "agent_links_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_links" ADD CONSTRAINT "agent_links_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_reports" ADD CONSTRAINT "agent_reports_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_reports" ADD CONSTRAINT "agent_reports_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_links_agent_idx" ON "agent_links" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "agent_reports_monitor_idx" ON "agent_reports" USING btree ("monitor_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_reports_auto_idx" ON "agent_reports" USING btree ("monitor_id") WHERE "agent_reports"."kind" = 'auto';--> statement-breakpoint
CREATE UNIQUE INDEX "agent_reports_incident_idx" ON "agent_reports" USING btree ("incident_id") WHERE "agent_reports"."kind" = 'down';