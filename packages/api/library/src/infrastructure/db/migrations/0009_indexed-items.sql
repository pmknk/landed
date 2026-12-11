CREATE TABLE "indexed_items" (
	"workspace_id" uuid NOT NULL,
	"location" text NOT NULL,
	"place_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"content" text NOT NULL,
	"skipped" text,
	"commit" text,
	"scanned_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "indexed_items_workspace_id_location_place_id_kind_name_pk" PRIMARY KEY("workspace_id","location","place_id","kind","name")
);
