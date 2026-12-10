CREATE TABLE "library_versions" (
	"item_kind" text NOT NULL,
	"item_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"saved_by" uuid NOT NULL,
	"saved_by_name" text,
	"saved_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "library_versions_item_version_unique" ON "library_versions" USING btree ("item_kind","item_id","version");