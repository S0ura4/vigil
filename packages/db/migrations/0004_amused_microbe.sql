CREATE TABLE "monitor_shares" (
	"monitor_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"can_edit" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_shares_monitor_id_user_id_pk" PRIMARY KEY("monitor_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "recipients" DROP CONSTRAINT "recipients_email_unique";--> statement-breakpoint
ALTER TABLE "monitors" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "recipients" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "monitor_shares" ADD CONSTRAINT "monitor_shares_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_shares" ADD CONSTRAINT "monitor_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "monitor_shares_user_idx" ON "monitor_shares" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipients" ADD CONSTRAINT "recipients_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "monitors_owner_idx" ON "monitors" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recipients_owner_email_idx" ON "recipients" USING btree ("owner_id","email");