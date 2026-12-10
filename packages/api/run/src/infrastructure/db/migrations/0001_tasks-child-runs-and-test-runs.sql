CREATE TABLE "test_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"kind" text NOT NULL,
	"worker_id" uuid NOT NULL,
	"project_id" uuid,
	"job_id" uuid NOT NULL,
	"request" jsonb NOT NULL,
	"state" text NOT NULL,
	"result" jsonb,
	"created_at" timestamp (3) with time zone NOT NULL,
	"started_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone
);
--> statement-breakpoint
DROP INDEX "tickets_project_number_unique";--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "kind" text DEFAULT 'pipeline' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "parent" jsonb;--> statement-breakpoint
CREATE INDEX "test_runs_workspace_index" ON "test_runs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_project_number_unique" ON "tickets" USING btree ("project_id","number") WHERE "tickets"."kind" <> 'child';