CREATE TABLE "chat_personal_settings" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"auto_apply_safe" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "chat_personal_settings_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "undo" jsonb DEFAULT '{}'::jsonb NOT NULL;