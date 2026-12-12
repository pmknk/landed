ALTER TABLE "agents" ADD COLUMN "commands_mode" text DEFAULT 'listed' NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "commands_allowed_by" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "commands_allowed_at" timestamp (3) with time zone;