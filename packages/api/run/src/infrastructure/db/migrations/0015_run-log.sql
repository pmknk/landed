CREATE TABLE "job_run_logs" (
	"job_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"context" jsonb,
	"entries" integer DEFAULT 0 NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"cut" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_log_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "run_log_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"job_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"entry" jsonb NOT NULL,
	"size" integer NOT NULL,
	"at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "job_run_logs_ticket_index" ON "job_run_logs" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "run_log_entries_ticket_index" ON "run_log_entries" USING btree ("ticket_id","id");--> statement-breakpoint
CREATE INDEX "run_log_entries_job_index" ON "run_log_entries" USING btree ("job_id","id");