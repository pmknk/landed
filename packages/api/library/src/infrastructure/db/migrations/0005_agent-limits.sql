ALTER TABLE "agents" ALTER COLUMN "max_turns" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "max_spend_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "max_minutes" integer;