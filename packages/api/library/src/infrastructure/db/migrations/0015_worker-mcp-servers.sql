CREATE TABLE "worker_mcp_scans" (
	"worker_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"reported_at" timestamp (3) with time zone,
	"rescan_requested_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "worker_mcp_server_hosts" (
	"server_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"transport" text NOT NULL,
	"seen_at" timestamp (3) with time zone NOT NULL,
	"listed_at" timestamp (3) with time zone,
	CONSTRAINT "worker_mcp_server_hosts_server_id_worker_id_scope_pk" PRIMARY KEY("server_id","worker_id","scope")
);
--> statement-breakpoint
CREATE TABLE "worker_mcp_servers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"enabled_at" timestamp (3) with time zone,
	"enabled_by" uuid,
	"tools" jsonb,
	"tools_checked_at" timestamp (3) with time zone,
	"tools_error" text,
	"tools_error_at" timestamp (3) with time zone,
	"list_requested_at" timestamp (3) with time zone,
	"last_seen_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "worker_mcp_server_hosts_worker_id_idx" ON "worker_mcp_server_hosts" USING btree ("worker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "worker_mcp_servers_workspace_id_name_unique" ON "worker_mcp_servers" USING btree ("workspace_id","name");