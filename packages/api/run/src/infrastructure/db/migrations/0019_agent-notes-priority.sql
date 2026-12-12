ALTER TABLE "tickets" ADD COLUMN "priority" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "agent_notes" jsonb DEFAULT '[]'::jsonb NOT NULL;