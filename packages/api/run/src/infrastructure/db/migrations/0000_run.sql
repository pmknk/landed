CREATE TABLE "inbox_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"run_id" uuid,
	"job_id" uuid,
	"type" text NOT NULL,
	"state" text NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"resolved_at" timestamp (3) with time zone,
	"resolved_by" uuid,
	"resolved_by_name" text,
	"resolution" jsonb
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"state" text NOT NULL,
	"status_line" text,
	"log" text NOT NULL,
	"question" jsonb,
	"answer" jsonb,
	"session_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"claimed_at" timestamp (3) with time zone,
	"heartbeat_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"project_key" text NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_by_name" text NOT NULL,
	"worker_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"main_branch" text NOT NULL,
	"pipeline_version" integer NOT NULL,
	"graph" jsonb NOT NULL,
	"library" jsonb NOT NULL,
	"run" jsonb NOT NULL,
	"status" text NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"finished_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE INDEX "inbox_items_workspace_state_index" ON "inbox_items" USING btree ("workspace_id","state");--> statement-breakpoint
CREATE INDEX "inbox_items_ticket_index" ON "inbox_items" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "jobs_worker_state_index" ON "jobs" USING btree ("worker_id","state","created_at");--> statement-breakpoint
CREATE INDEX "jobs_ticket_index" ON "jobs" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "jobs_state_heartbeat_index" ON "jobs" USING btree ("state","heartbeat_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_project_number_unique" ON "tickets" USING btree ("project_id","number");--> statement-breakpoint
CREATE INDEX "tickets_workspace_project_index" ON "tickets" USING btree ("workspace_id","project_id");