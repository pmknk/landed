ALTER TABLE "tickets" ALTER COLUMN "worker_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "ticket_type" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "labels" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "earlier_runs" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "started_at" timestamp (3) with time zone;--> statement-breakpoint
UPDATE "tickets" SET "started_at" = "created_at" WHERE "started_at" IS NULL AND "status" <> 'draft';