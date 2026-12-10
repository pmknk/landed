ALTER TABLE "tickets" ADD COLUMN "repositories" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Data step: a ticket's folder and main branch become its one, primary repository, keyed as the
-- project migration keys it (the folder's last name in lower-case kebab case, else `main`). A
-- child run of a test run in a temporary folder (empty folder) has none.
WITH "named" AS (
	SELECT "id", "folder", "main_branch",
		regexp_replace(
			regexp_replace(
				lower(regexp_replace(regexp_replace("folder", '[\\/]+$', ''), '^.*[\\/]', '')),
				'[^a-z0-9]+', '-', 'g'),
			'^[^a-z]+', '') AS "slug"
	FROM "tickets"
	WHERE "folder" <> '' AND "repositories" = '[]'::jsonb
), "keyed" AS (
	SELECT "id", "folder", "main_branch",
		coalesce(nullif(regexp_replace(left("slug", 30), '-+$', ''), ''), 'main') AS "key"
	FROM "named"
)
UPDATE "tickets" SET "repositories" = jsonb_build_array(jsonb_build_object(
	'key', "keyed"."key",
	'name', '',
	'folder', "keyed"."folder",
	'mainBranch', "keyed"."main_branch",
	'primary', true
))
FROM "keyed"
WHERE "tickets"."id" = "keyed"."id";
--> statement-breakpoint
-- Jobs not over yet carry the project as the worker gets it: its repositories now.
UPDATE "jobs" SET "payload" = jsonb_set("payload", '{project}', jsonb_build_object(
	'id', "payload"->'project'->'id',
	'repositories', "tickets"."repositories"
))
FROM "tickets"
WHERE "jobs"."ticket_id" = "tickets"."id"
	AND "jobs"."state" IN ('queued', 'running', 'waiting_for_answer')
	AND jsonb_typeof("payload"->'project') = 'object'
	AND "payload"->'project' ? 'folder'
	AND "tickets"."repositories" <> '[]'::jsonb;
--> statement-breakpoint
-- Jobs that are over keep their payload for the record; a worker never reads it again, but the
-- API parses it, so their project becomes the same shape.
UPDATE "jobs" SET "payload" = jsonb_set("payload", '{project}', jsonb_build_object(
	'id', "payload"->'project'->'id',
	'repositories', jsonb_build_array(jsonb_build_object(
		'key', 'main',
		'name', '',
		'folder', "payload"->'project'->'folder',
		'mainBranch', "payload"->'project'->'mainBranch',
		'primary', true
	))
))
WHERE jsonb_typeof("payload"->'project') = 'object'
	AND "payload"->'project' ? 'folder';
