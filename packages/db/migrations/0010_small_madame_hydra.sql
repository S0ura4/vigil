CREATE TABLE "monitor_recipient_mutes" (
	"monitor_id" uuid NOT NULL,
	"email" text NOT NULL,
	"muted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_recipient_mutes_monitor_id_email_pk" PRIMARY KEY("monitor_id","email")
);
--> statement-breakpoint
ALTER TABLE "monitor_recipient_mutes" ADD CONSTRAINT "monitor_recipient_mutes_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_recipient_mutes" ADD CONSTRAINT "monitor_recipient_mutes_muted_by_users_id_fk" FOREIGN KEY ("muted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;