CREATE TABLE "usage_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"project_id" uuid,
	"ticket_id" uuid,
	"step" text,
	"agent_name" text,
	"worker_id" uuid,
	"person_id" uuid,
	"person_name" text,
	"model" text,
	"input_tokens" bigint,
	"output_tokens" bigint,
	"cache_write_tokens" bigint,
	"cache_read_tokens" bigint,
	"models" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cost_usd" double precision,
	"turns" integer,
	"started_at" timestamp (3) with time zone NOT NULL,
	"finished_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "live_usage" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "usage_records_job_unique" ON "usage_records" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "usage_records_workspace_finished_index" ON "usage_records" USING btree ("workspace_id","finished_at");--> statement-breakpoint
CREATE INDEX "usage_records_ticket_index" ON "usage_records" USING btree ("ticket_id");--> statement-breakpoint
-- Backfill: every job that reported a cost before tokens were recorded becomes a usage record
-- with null tokens (unknown, not zero). A ticket's agent run keeps its cost on the ticket's
-- block run (current run and earlier runs); a test run and "Help me write" on the test run; an
-- "Ask AI" answer on its message.
INSERT INTO "usage_records" ("id", "workspace_id", "job_id", "kind", "project_id", "ticket_id", "step", "agent_name", "worker_id", "person_id", "person_name", "model", "cost_usd", "turns", "started_at", "finished_at")
SELECT DISTINCT ON (j."id")
	j."id", j."workspace_id", j."id", 'ticketRun', t."project_id",
	COALESCE((t."parent"->>'ticketId')::uuid, t."id"),
	r->>'title', j."payload"->'agent'->'agent'->>'name', j."worker_id",
	t."created_by", t."created_by_name", j."payload"->'agent'->'agent'->>'model',
	(r->>'costUsd')::double precision, (r->>'turns')::integer,
	COALESCE(j."claimed_at", j."created_at"), COALESCE(j."finished_at", (r->>'finishedAt')::timestamptz, j."created_at")
FROM "jobs" j
JOIN "tickets" t ON t."id" = j."ticket_id"
CROSS JOIN LATERAL (
	SELECT x AS r FROM jsonb_array_elements(COALESCE(t."run"->'runs', '[]'::jsonb)) x
	UNION ALL
	SELECT y FROM jsonb_array_elements(t."earlier_runs") e, jsonb_array_elements(COALESCE(e->'runs', '[]'::jsonb)) y
) runs
WHERE r->>'jobId' = j."id"::text AND r->>'costUsd' IS NOT NULL
ON CONFLICT ("job_id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "usage_records" ("id", "workspace_id", "job_id", "kind", "project_id", "agent_name", "worker_id", "person_id", "model", "cost_usd", "turns", "started_at", "finished_at")
SELECT
	j."id", tr."workspace_id", j."id",
	CASE WHEN tr."kind" = 'write' THEN 'helpWrite' ELSE 'testRun' END,
	tr."project_id", j."payload"->'agent'->'agent'->>'name', tr."worker_id", tr."created_by",
	COALESCE(j."payload"->'agent'->'agent'->>'model', j."payload"->'testRun'->'write'->>'model'),
	(tr."result"->>'costUsd')::double precision, (tr."result"->>'turns')::integer,
	COALESCE(tr."started_at", j."claimed_at", tr."created_at"), COALESCE(tr."finished_at", j."finished_at", tr."created_at")
FROM "test_runs" tr
JOIN "jobs" j ON j."id" = tr."job_id"
WHERE tr."result"->>'costUsd' IS NOT NULL
ON CONFLICT ("job_id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "usage_records" ("id", "workspace_id", "job_id", "kind", "project_id", "worker_id", "person_id", "model", "cost_usd", "turns", "started_at", "finished_at")
SELECT
	m."job_id", c."workspace_id", m."job_id", 'askAi',
	(j."payload"->'project'->>'id')::uuid, COALESCE(j."worker_id", c."worker_id"), c."user_id", m."model",
	m."cost_usd", m."turns",
	COALESCE(j."claimed_at", m."created_at"), COALESCE(m."finished_at", j."finished_at", m."created_at")
FROM "chat_messages" m
JOIN "chat_conversations" c ON c."id" = m."conversation_id"
LEFT JOIN "jobs" j ON j."id" = m."job_id"
WHERE m."job_id" IS NOT NULL AND m."cost_usd" IS NOT NULL
ON CONFLICT ("job_id") DO NOTHING;
