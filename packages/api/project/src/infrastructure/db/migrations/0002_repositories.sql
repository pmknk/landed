ALTER TABLE "projects" ADD COLUMN "repositories" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Data step: each project's folder and main branch become its one, primary repository, keyed
-- from the folder's last name in lower-case kebab case (`main` when that leaves no key), as
-- `repositoryKeyFromFolder` in the contracts does.
WITH "named" AS (
	SELECT "id", "folder", "main_branch",
		regexp_replace(
			regexp_replace(
				lower(regexp_replace(regexp_replace("folder", '[\\/]+$', ''), '^.*[\\/]', '')),
				'[^a-z0-9]+', '-', 'g'),
			'^[^a-z]+', '') AS "slug"
	FROM "projects"
	WHERE "repositories" = '[]'::jsonb
), "keyed" AS (
	SELECT "id", "folder", "main_branch",
		coalesce(nullif(regexp_replace(left("slug", 30), '-+$', ''), ''), 'main') AS "key"
	FROM "named"
)
UPDATE "projects" SET "repositories" = jsonb_build_array(jsonb_build_object(
	'key', "keyed"."key",
	'name', '',
	'folder', "keyed"."folder",
	'mainBranch', "keyed"."main_branch",
	'primary', true
))
FROM "keyed"
WHERE "projects"."id" = "keyed"."id";
