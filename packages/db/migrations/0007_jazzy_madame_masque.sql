ALTER TABLE "monitors" ADD COLUMN "url_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "monitors_url_key_idx" ON "monitors" USING btree ("url_key");