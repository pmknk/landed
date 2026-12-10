ALTER TABLE "tickets" ADD COLUMN "wake_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "wait_hook" text;--> statement-breakpoint
CREATE INDEX "tickets_wake_at_index" ON "tickets" USING btree ("wake_at") WHERE "tickets"."wake_at" is not null;--> statement-breakpoint
CREATE INDEX "tickets_wait_hook_index" ON "tickets" USING btree ("wait_hook") WHERE "tickets"."wait_hook" is not null;