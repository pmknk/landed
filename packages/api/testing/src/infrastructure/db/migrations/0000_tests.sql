CREATE TABLE "machine_test_scans" (
	"workspace_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"scanned_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "machine_test_scans_workspace_id_worker_id_pk" PRIMARY KEY("workspace_id","worker_id")
);
--> statement-breakpoint
CREATE TABLE "machine_tests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"path" text NOT NULL,
	"key" text NOT NULL,
	"spec" jsonb NOT NULL,
	"markdown" text NOT NULL,
	"body" text NOT NULL,
	"script" text,
	"scanned_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_images" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mime" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"test_key" text NOT NULL,
	"test_id" uuid,
	"title" text NOT NULL,
	"source" text NOT NULL,
	"environment" text NOT NULL,
	"status" text NOT NULL,
	"mode" text NOT NULL,
	"reason" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"verdict" text,
	"duration_ms" integer,
	"cost_usd" double precision,
	"worker_id" uuid,
	"ticket_id" uuid,
	"ticket_key" text,
	"step_title" text,
	"job_id" uuid,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_revisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"test_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"ticket_key" text NOT NULL,
	"markdown" text NOT NULL,
	"base_markdown" text NOT NULL,
	"base_version" integer NOT NULL,
	"author_name" text,
	"state" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_versions" (
	"test_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"markdown" text NOT NULL,
	"by_name" text,
	"note" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "test_versions_test_id_version_pk" PRIMARY KEY("test_id","version")
);
--> statement-breakpoint
CREATE TABLE "tests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"spec" jsonb NOT NULL,
	"markdown" text NOT NULL,
	"body" text NOT NULL,
	"status" text NOT NULL,
	"ticket_id" uuid,
	"ticket_key" text,
	"version" integer NOT NULL,
	"script" text,
	"script_updated_at" timestamp (3) with time zone,
	"created_by" uuid,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "machine_tests_workspace_id_idx" ON "machine_tests" USING btree ("workspace_id","worker_id");--> statement-breakpoint
CREATE INDEX "test_results_workspace_id_created_at_idx" ON "test_results" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "test_results_ticket_id_idx" ON "test_results" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "test_revisions_workspace_id_state_idx" ON "test_revisions" USING btree ("workspace_id","state");--> statement-breakpoint
CREATE INDEX "tests_workspace_id_key_idx" ON "tests" USING btree ("workspace_id","key");--> statement-breakpoint
CREATE INDEX "tests_ticket_id_idx" ON "tests" USING btree ("ticket_id");