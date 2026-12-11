ALTER TABLE "tickets" ADD COLUMN "parent_ticket_id" uuid;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "parent_number" integer;--> statement-breakpoint
CREATE INDEX "tickets_parent_index" ON "tickets" USING btree ("parent_ticket_id") WHERE "tickets"."parent_ticket_id" is not null;