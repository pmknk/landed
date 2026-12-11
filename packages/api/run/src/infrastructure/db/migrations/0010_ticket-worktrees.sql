CREATE TABLE "ticket_worktrees" (
	"ticket_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"ticket_dir" text NOT NULL,
	"home" text NOT NULL,
	"repos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reported_at" timestamp (3) with time zone NOT NULL,
	"removed_at" timestamp (3) with time zone,
	"removal_test_run_id" uuid,
	"removal_requested_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE INDEX "ticket_worktrees_present_index" ON "ticket_worktrees" USING btree ("workspace_id") WHERE "ticket_worktrees"."removed_at" is null;