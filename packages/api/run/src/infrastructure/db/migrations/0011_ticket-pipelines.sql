ALTER TABLE "tickets" ADD COLUMN "pipeline_id" uuid;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "pipeline_name" text;--> statement-breakpoint
CREATE INDEX "tickets_pipeline_index" ON "tickets" USING btree ("project_id","pipeline_id") WHERE "tickets"."pipeline_id" is not null;--> statement-breakpoint
-- Every pipeline ticket so far ran its project's one pipeline, which became the project's
-- default "Feature" pipeline with the project's id (pipeline migration 0002).
UPDATE "tickets" SET "pipeline_id" = "project_id", "pipeline_name" = 'Feature' WHERE "kind" = 'pipeline';
