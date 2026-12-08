ALTER TYPE "public"."check_category" ADD VALUE 'not_found';--> statement-breakpoint
ALTER TYPE "public"."check_category" ADD VALUE 'forbidden';--> statement-breakpoint
ALTER TYPE "public"."check_category" ADD VALUE 'bot_challenge';--> statement-breakpoint
ALTER TYPE "public"."check_category" ADD VALUE 'auth_required';--> statement-breakpoint
ALTER TYPE "public"."check_category" ADD VALUE 'rate_limited';--> statement-breakpoint
ALTER TYPE "public"."check_category" ADD VALUE 'unavailable';--> statement-breakpoint
ALTER TABLE "monitor_state" ADD COLUMN "backoff_sec" integer;--> statement-breakpoint
ALTER TABLE "monitor_state" ADD COLUMN "next_check_at" timestamp with time zone;