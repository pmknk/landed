CREATE TABLE "terminal_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"start" text NOT NULL,
	"label" text NOT NULL,
	"folder" text NOT NULL,
	"branch" text,
	"ticket_key" text,
	"started_at" timestamp (3) with time zone NOT NULL,
	"ended_at" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "allow_terminal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "terminal_sessions_worker_open_idx" ON "terminal_sessions" USING btree ("worker_id","user_id") WHERE "terminal_sessions"."ended_at" is null;