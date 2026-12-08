CREATE TABLE "monitor_pins" (
	"user_id" uuid NOT NULL,
	"monitor_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "monitor_pins_user_id_monitor_id_pk" PRIMARY KEY("user_id","monitor_id")
);
--> statement-breakpoint
ALTER TABLE "monitor_pins" ADD CONSTRAINT "monitor_pins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_pins" ADD CONSTRAINT "monitor_pins_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;