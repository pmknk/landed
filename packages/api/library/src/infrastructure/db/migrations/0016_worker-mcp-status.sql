ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "status" text DEFAULT 'unchecked' NOT NULL;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "status_reason" text;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "sign_in" text;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "tool_count" integer;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "tools" jsonb;--> statement-breakpoint
ALTER TABLE "worker_mcp_server_hosts" ADD COLUMN "suggested_template" text;