CREATE TABLE "global_skills" (
	"workspace_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"invocation" text NOT NULL,
	"files" jsonb NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"scanned_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "global_skills_workspace_id_worker_id_folder_pk" PRIMARY KEY("workspace_id","worker_id","folder")
);
--> statement-breakpoint
CREATE TABLE "repo_skills" (
	"workspace_id" uuid NOT NULL,
	"repository_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"invocation" text NOT NULL,
	"files" jsonb NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"commit" text NOT NULL,
	"scanned_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "repo_skills_workspace_id_repository_id_folder_pk" PRIMARY KEY("workspace_id","repository_id","folder")
);
--> statement-breakpoint
CREATE TABLE "skill_blobs" (
	"workspace_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "skill_blobs_workspace_id_sha256_pk" PRIMARY KEY("workspace_id","sha256")
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "skills" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Every extra file of a skill says whether it is executable (as Save to repository made a file
-- that starts with `#!`) and where a binary file's bytes are.
UPDATE "skills" SET "files" = COALESCE((
	SELECT jsonb_agg("file" || jsonb_build_object(
		'executable', COALESCE("file"->'executable', to_jsonb(left("file"->>'content', 2) = '#!')),
		'blob', COALESCE("file"->'blob', 'null'::jsonb)) ORDER BY "at")
	FROM jsonb_array_elements("skills"."files") WITH ORDINALITY AS "f"("file", "at")
), '[]'::jsonb);
--> statement-breakpoint
-- A linked skill becomes the Repo skill of its repository's folder: its index row, made from
-- what Landed kept of it unless a scan made one already.
INSERT INTO "repo_skills" ("workspace_id", "repository_id", "folder", "name", "description", "invocation", "files", "skipped", "commit", "scanned_at")
SELECT "s"."workspace_id",
	("s"."source"->>'repositoryId')::uuid,
	regexp_replace("s"."source"->>'path', '^.*/', ''),
	"s"."folder_name",
	"s"."description",
	"s"."invocation",
	jsonb_build_array(jsonb_build_object('path', 'SKILL.md', 'size', octet_length("s"."body"), 'binary', false, 'executable', false))
		|| COALESCE((
			SELECT jsonb_agg(jsonb_build_object('path', "file"->>'path', 'size', octet_length("file"->>'content'), 'binary', false, 'executable', COALESCE(("file"->>'executable')::boolean, false)) ORDER BY "file"->>'path')
			FROM jsonb_array_elements("s"."files") AS "f"("file")
		), '[]'::jsonb),
	'[]'::jsonb,
	"s"."source"->>'commit',
	"s"."updated_at"
FROM "skills" AS "s"
WHERE "s"."source" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- An agent's skills become references: a linked skill's become its Repo skill's, the others'
-- stay the Landed skill's; ids of skills that are gone are dropped. Saved versions too.
CREATE FUNCTION "pg_temp"."skill_refs_of"("workspace" uuid, "ids" jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
	SELECT COALESCE(jsonb_agg(
		CASE WHEN "s"."source" IS NOT NULL
			THEN jsonb_build_object('kind', 'repo', 'repositoryId', "s"."source"->>'repositoryId', 'folder', regexp_replace("s"."source"->>'path', '^.*/', ''))
			ELSE jsonb_build_object('kind', 'landed', 'skillId', "s"."id")
		END ORDER BY "u"."at"), '[]'::jsonb)
	FROM jsonb_array_elements_text(COALESCE("ids", '[]'::jsonb)) WITH ORDINALITY AS "u"("id", "at")
	JOIN "skills" AS "s" ON "s"."id"::text = "u"."id" AND "s"."workspace_id" = "workspace"
$$;
--> statement-breakpoint
UPDATE "agents" SET "skills" = "pg_temp"."skill_refs_of"("workspace_id", "skill_ids");
--> statement-breakpoint
UPDATE "library_versions"
SET "snapshot" = ("snapshot" - 'skillIds') || jsonb_build_object('skills', "pg_temp"."skill_refs_of"("workspace_id", "snapshot"->'skillIds'))
WHERE "item_kind" = 'agent' AND "snapshot" ? 'skillIds';
--> statement-breakpoint
-- The synced copies of linked skills go: their Repo skills are the source of truth now.
DELETE FROM "skills" WHERE "source" IS NOT NULL;
