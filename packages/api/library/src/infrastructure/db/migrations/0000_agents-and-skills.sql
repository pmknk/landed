CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"model" text NOT NULL,
	"instructions" text NOT NULL,
	"files_access" text NOT NULL,
	"commands" jsonb NOT NULL,
	"internet" text NOT NULL,
	"sites" jsonb NOT NULL,
	"sub_agents" boolean NOT NULL,
	"tools" jsonb NOT NULL,
	"skill_ids" jsonb NOT NULL,
	"use_repository_skills" boolean NOT NULL,
	"max_turns" integer NOT NULL,
	"max_spend_cents" integer NOT NULL,
	"template" text,
	"version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"folder_name" text NOT NULL,
	"description" text NOT NULL,
	"invocation" text NOT NULL,
	"body" text NOT NULL,
	"files" jsonb NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "agents_workspace_id_idx" ON "agents" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "skills_workspace_id_folder_name_unique" ON "skills" USING btree ("workspace_id","folder_name");