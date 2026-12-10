CREATE TABLE "repositories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"main_branch" text NOT NULL,
	"remote_url" text,
	"locations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "repository_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "repositories_workspace_id_key_unique" ON "repositories" USING btree ("workspace_id","key");--> statement-breakpoint
-- Data step: repositories become the workspace's. Each project's repositories become workspace
-- repositories, the primary one first, located on the project's worker at their folder. The
-- same folder on the same worker (trailing slashes aside, as `folderIdentity` compares) is one
-- repository; a key another repository of the workspace has gets `-2`, `-3`… The project keeps
-- them, in the same order, as its default repositories.
--
-- Saved pipelines and tickets name repositories by key, so a key that changed is rewritten
-- where the project's maps and tickets name it: the blocks of its saved pipeline and of each
-- ticket's copy (an agent's repositories, a script's "Run in", Push & PR's picked keys), each
-- ticket's repositories, repository changes, pull requests and CI wait targets, and the
-- repositories in the payloads of its jobs. Flows of the library are not rewritten: a flow is
-- shared by projects, so one key cannot be right for all of them.
CREATE FUNCTION pg_temp.landed_folder(folder text) RETURNS text
	LANGUAGE sql IMMUTABLE AS $$ SELECT regexp_replace(btrim(folder), '[\\/]+$', '') $$;
--> statement-breakpoint
CREATE FUNCTION pg_temp.landed_rekey(rekey jsonb, key text) RETURNS text
	LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(rekey->>key, key) $$;
--> statement-breakpoint
-- An array of keys, rekeyed; anything else as it is.
CREATE FUNCTION pg_temp.landed_rekey_keys(rekey jsonb, keys jsonb) RETURNS jsonb
	LANGUAGE sql IMMUTABLE AS $$
	SELECT CASE WHEN jsonb_typeof(keys) = 'array' THEN coalesce((
		SELECT jsonb_agg(CASE WHEN jsonb_typeof(item) = 'string'
			THEN to_jsonb(pg_temp.landed_rekey(rekey, item #>> '{}')) ELSE item END ORDER BY place)
		FROM jsonb_array_elements(keys) WITH ORDINALITY AS listed(item, place)), '[]'::jsonb)
	ELSE keys END $$;
--> statement-breakpoint
-- The array at `path` of `holder`, each object's `field` rekeyed; `holder` as it is without one.
CREATE FUNCTION pg_temp.landed_rekey_field(rekey jsonb, holder jsonb, path text[], field text)
	RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
	SELECT CASE WHEN jsonb_typeof(holder #> path) = 'array' THEN jsonb_set(holder, path, coalesce((
		SELECT jsonb_agg(CASE WHEN jsonb_typeof(item -> field) = 'string'
			THEN jsonb_set(item, ARRAY[field], to_jsonb(pg_temp.landed_rekey(rekey, item ->> field)))
			ELSE item END ORDER BY place)
		FROM jsonb_array_elements(holder #> path) WITH ORDINALITY AS listed(item, place)), '[]'::jsonb))
	ELSE holder END $$;
--> statement-breakpoint
-- A map's blocks with the repository keys they name rekeyed.
CREATE FUNCTION pg_temp.landed_rekey_graph(rekey jsonb, graph jsonb) RETURNS jsonb
	LANGUAGE sql IMMUTABLE AS $$
	SELECT CASE WHEN jsonb_typeof(graph -> 'nodes') = 'array' THEN jsonb_set(graph, '{nodes}', coalesce((
		SELECT jsonb_agg(node
			|| CASE WHEN jsonb_typeof(node -> 'repositories') = 'array' THEN jsonb_build_object(
				'repositories', pg_temp.landed_rekey_keys(rekey, node -> 'repositories')) ELSE '{}'::jsonb END
			|| CASE WHEN jsonb_typeof(node -> 'repository') = 'string' THEN jsonb_build_object(
				'repository', pg_temp.landed_rekey(rekey, node ->> 'repository')) ELSE '{}'::jsonb END
			|| CASE WHEN jsonb_typeof(node -> 'repositoryKeys') = 'array' THEN jsonb_build_object(
				'repositoryKeys', pg_temp.landed_rekey_keys(rekey, node -> 'repositoryKeys')) ELSE '{}'::jsonb END
			|| CASE WHEN jsonb_typeof(node -> 'repos' -> 'keys') = 'array' THEN jsonb_build_object(
				'repos', jsonb_set(node -> 'repos', '{keys}',
					pg_temp.landed_rekey_keys(rekey, node -> 'repos' -> 'keys'))) ELSE '{}'::jsonb END
			ORDER BY place)
		FROM jsonb_array_elements(graph -> 'nodes') WITH ORDINALITY AS listed(node, place)), '[]'::jsonb))
	ELSE graph END $$;
--> statement-breakpoint
-- A ticket's run with the repository keys it names rekeyed.
CREATE FUNCTION pg_temp.landed_rekey_run(rekey jsonb, run jsonb) RETURNS jsonb
	LANGUAGE sql IMMUTABLE AS $$
	SELECT CASE WHEN jsonb_typeof(next -> 'runs') = 'array' THEN jsonb_set(next, '{runs}', coalesce((
		SELECT jsonb_agg(CASE WHEN jsonb_typeof(item -> 'wait') = 'object'
			THEN pg_temp.landed_rekey_field(rekey, item, '{wait,targets}', 'repo') ELSE item END
			ORDER BY place)
		FROM jsonb_array_elements(next -> 'runs') WITH ORDINALITY AS listed(item, place)), '[]'::jsonb))
	ELSE next END
	FROM (SELECT pg_temp.landed_rekey_field(rekey,
		pg_temp.landed_rekey_field(rekey, run, '{repoChanges}', 'key'), '{pullRequests}', 'repo') AS next) AS step $$;
--> statement-breakpoint
DO $$
DECLARE
	project record;
	repository record;
	found_id uuid;
	found_key text;
	suffix integer;
	ids jsonb;
	rekey jsonb;
BEGIN
	FOR project IN
		SELECT "id", "workspace_id", "worker_id", "repositories", "created_at"
		FROM "projects" ORDER BY "workspace_id", "created_at", "id"
	LOOP
		ids := '[]'::jsonb;
		rekey := '{}'::jsonb;
		FOR repository IN
			SELECT "item", "place" FROM jsonb_array_elements(project."repositories")
				WITH ORDINALITY AS listed("item", "place")
			ORDER BY coalesce(("item" ->> 'primary')::boolean, false) DESC, "place"
		LOOP
			found_id := NULL;
			SELECT "repositories"."id", "repositories"."key" INTO found_id, found_key
			FROM "repositories", jsonb_array_elements("repositories"."locations") AS "location"
			WHERE "repositories"."workspace_id" = project."workspace_id"
				AND "location" ->> 'workerId' = project."worker_id"::text
				AND pg_temp.landed_folder("location" ->> 'folder')
					= pg_temp.landed_folder(repository."item" ->> 'folder')
			LIMIT 1;
			IF found_id IS NULL THEN
				found_key := repository."item" ->> 'key';
				suffix := 1;
				WHILE EXISTS (SELECT 1 FROM "repositories" WHERE "workspace_id" = project."workspace_id"
					AND "key" = found_key)
				LOOP
					suffix := suffix + 1;
					found_key := regexp_replace(left(repository."item" ->> 'key',
						30 - length(suffix::text) - 1), '-+$', '') || '-' || suffix;
				END LOOP;
				found_id := gen_random_uuid();
				INSERT INTO "repositories" ("id", "workspace_id", "key", "name", "main_branch",
					"remote_url", "locations", "version", "created_at", "updated_at")
				VALUES (found_id, project."workspace_id", found_key,
					coalesce(repository."item" ->> 'name', ''),
					coalesce(repository."item" ->> 'mainBranch', 'main'), NULL,
					CASE WHEN project."worker_id" IS NULL THEN '[]'::jsonb
						ELSE jsonb_build_array(jsonb_build_object('workerId', project."worker_id",
							'folder', pg_temp.landed_folder(repository."item" ->> 'folder'))) END,
					1, project."created_at", now());
			END IF;
			IF NOT ids @> to_jsonb(found_id::text) THEN
				ids := ids || to_jsonb(found_id::text);
			END IF;
			IF found_key <> repository."item" ->> 'key' THEN
				rekey := rekey || jsonb_build_object(repository."item" ->> 'key', found_key);
			END IF;
		END LOOP;
		UPDATE "projects" SET "repository_ids" = ids WHERE "id" = project."id";
		CONTINUE WHEN rekey = '{}'::jsonb;
		IF to_regclass('pipelines') IS NOT NULL THEN
			EXECUTE 'UPDATE "pipelines" SET "graph" = pg_temp.landed_rekey_graph($1, "graph")
				WHERE "project_id" = $2' USING rekey, project."id";
		END IF;
		IF to_regclass('tickets') IS NOT NULL THEN
			EXECUTE 'UPDATE "tickets" SET
				"graph" = pg_temp.landed_rekey_graph($1, "graph"),
				"repositories" = pg_temp.landed_rekey_field($1,
					jsonb_build_object(''list'', "repositories"), ''{list}'', ''key'') -> ''list'',
				"run" = pg_temp.landed_rekey_run($1, "run")
				WHERE "project_id" = $2' USING rekey, project."id";
		END IF;
		IF to_regclass('jobs') IS NOT NULL AND to_regclass('tickets') IS NOT NULL THEN
			EXECUTE 'UPDATE "jobs" SET "payload" = jsonb_set(
				CASE WHEN jsonb_typeof("payload" -> ''runIn'') = ''string''
					THEN jsonb_set("payload", ''{runIn}'',
						to_jsonb(pg_temp.landed_rekey($1, "payload" ->> ''runIn'')))
					ELSE "payload" END
				|| CASE WHEN jsonb_typeof("payload" -> ''repositories'') = ''array''
					THEN jsonb_build_object(''repositories'',
						pg_temp.landed_rekey_keys($1, "payload" -> ''repositories''))
					ELSE ''{}''::jsonb END,
				''{project}'', CASE WHEN jsonb_typeof("payload" -> ''project'') = ''object''
					THEN pg_temp.landed_rekey_field($1, "payload" -> ''project'', ''{repositories}'', ''key'')
					ELSE "payload" -> ''project'' END)
				FROM "tickets"
				WHERE "jobs"."ticket_id" = "tickets"."id" AND "tickets"."project_id" = $2
					AND "jobs"."state" IN (''queued'', ''running'', ''waiting_for_answer'')'
				USING rekey, project."id";
		END IF;
	END LOOP;
END $$;
