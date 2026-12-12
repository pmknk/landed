CREATE TABLE "page_versions" (
	"page_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"manifest" jsonb NOT NULL,
	"page_json" text,
	"files" jsonb NOT NULL,
	"size" integer NOT NULL,
	"hash" text NOT NULL,
	"status" text NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp (3) with time zone,
	"reason" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "page_versions_page_id_number_pk" PRIMARY KEY("page_id","number")
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"source_kind" text NOT NULL,
	"worker_id" uuid,
	"source_dir" text,
	"repository_id" uuid,
	"repository_key" text,
	"folder" text,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"icon" text DEFAULT 'layout' NOT NULL,
	"on_worker" boolean DEFAULT false NOT NULL,
	"project_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"on_workspace" boolean DEFAULT false NOT NULL,
	"nav_label" text,
	"nav_icon" text,
	"approved_version" integer,
	"latest_version" integer,
	"synced_hash" text,
	"last_synced_at" timestamp (3) with time zone,
	"sync_error" text,
	"created_by" uuid,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "page_folders" jsonb;--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "page_folders_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "page_versions" ADD CONSTRAINT "page_versions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pages_workspace_id_idx" ON "pages" USING btree ("workspace_id");