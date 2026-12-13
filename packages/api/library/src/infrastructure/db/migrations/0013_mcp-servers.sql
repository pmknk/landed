CREATE TABLE "mcp_servers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"transport" text NOT NULL,
	"command" text NOT NULL,
	"args" jsonb NOT NULL,
	"url" text NOT NULL,
	"env" jsonb NOT NULL,
	"headers" jsonb NOT NULL,
	"read_only_tools" jsonb NOT NULL,
	"tools" jsonb,
	"tools_checked_at" timestamp (3) with time zone,
	"tools_error" text,
	"tools_error_at" timestamp (3) with time zone,
	"version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "mcp_servers" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_servers_workspace_id_name_unique" ON "mcp_servers" USING btree ("workspace_id","name");