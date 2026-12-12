ALTER TABLE "usage_records" ADD COLUMN "claude_code_cost_usd" double precision;--> statement-breakpoint
ALTER TABLE "usage_records" ADD COLUMN "priced" text;--> statement-breakpoint
ALTER TABLE "usage_records" ADD COLUMN "partial" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_records" ADD COLUMN "auth_mode" text;
--> statement-breakpoint
-- Records kept before this carry Claude Code's own cost.
UPDATE "usage_records" SET "priced" = 'claude-code' WHERE "cost_usd" IS NOT NULL;
