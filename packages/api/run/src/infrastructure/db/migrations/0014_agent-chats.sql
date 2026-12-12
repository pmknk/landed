ALTER TABLE "chat_conversations" ADD COLUMN "kind" text DEFAULT 'askAi' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "agent_chat" jsonb;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "steps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "question" jsonb;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "chat_id" uuid;