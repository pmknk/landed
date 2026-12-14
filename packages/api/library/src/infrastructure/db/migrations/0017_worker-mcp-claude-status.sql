ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "status_source" text;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "run_tools" jsonb;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "run_tools_at" timestamp (3) with time zone;