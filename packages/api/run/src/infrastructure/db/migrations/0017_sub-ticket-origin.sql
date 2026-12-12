ALTER TABLE "tickets" ADD COLUMN "created_by_run_id" uuid;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "created_by_node_id" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "created_by_node_title" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "branch_from" text;