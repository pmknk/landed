CREATE TABLE "pipeline_pick_rules" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
-- A project had one pipeline, keyed by the project: it keeps the project's id as its own id,
-- becomes the project's default and is named "Feature".
ALTER TABLE "pipelines" DROP CONSTRAINT "pipelines_pkey";--> statement-breakpoint
ALTER TABLE "pipelines" ALTER COLUMN "graph" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "id" uuid;--> statement-breakpoint
UPDATE "pipelines" SET "id" = "project_id";--> statement-breakpoint
ALTER TABLE "pipelines" ALTER COLUMN "id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "pipelines" ADD PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "name" text DEFAULT 'Feature' NOT NULL;--> statement-breakpoint
ALTER TABLE "pipelines" ALTER COLUMN "name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "color" text DEFAULT 'blue' NOT NULL;--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "pipelines" SET "is_default" = true;--> statement-breakpoint
CREATE INDEX "pipelines_project_index" ON "pipelines" USING btree ("workspace_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pipelines_one_default_per_project" ON "pipelines" USING btree ("project_id") WHERE "pipelines"."is_default";
