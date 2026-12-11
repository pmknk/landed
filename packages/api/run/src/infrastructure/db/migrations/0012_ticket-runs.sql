ALTER TABLE "tickets" ADD COLUMN "run_started_by" text;--> statement-breakpoint
-- A started ticket's current run was started by the person who created or started it: the
-- best guess for rows from before runs knew who started them.
UPDATE "tickets" SET "run_started_by" = "created_by_name" WHERE "started_at" IS NOT NULL;--> statement-breakpoint
-- Earlier runs of pipeline tickets so far ran the project's one pipeline, which became its
-- default "Feature" pipeline with the project's id (pipeline migration 0002).
UPDATE "tickets" SET "earlier_runs" = (
    SELECT jsonb_agg("earlier" || jsonb_build_object('pipelineId', "project_id", 'pipelineName', 'Feature') ORDER BY "position")
    FROM jsonb_array_elements("earlier_runs") WITH ORDINALITY AS "runs"("earlier", "position")
) WHERE "kind" = 'pipeline' AND jsonb_array_length("earlier_runs") > 0;
