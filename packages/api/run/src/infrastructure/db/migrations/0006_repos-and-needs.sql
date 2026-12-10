ALTER TABLE "jobs" ALTER COLUMN "worker_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "needs" jsonb DEFAULT '{"repos":[],"secrets":[],"github":null}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "default_repos" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "repos" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "jobs_workspace_state_index" ON "jobs" USING btree ("workspace_id","state","created_at");--> statement-breakpoint
-- Data step: a ticket's repositories were its project's, each with its folder. They are its
-- project's default repositories and its own (`@Ticket.repos`), the primary one first. The
-- worker it was on stays its worker: its worktrees are there.
UPDATE "tickets" SET
	"default_repos" = "keys"."keys",
	"repos" = "keys"."keys"
FROM (
	SELECT "id", coalesce((
		SELECT jsonb_agg("item" -> 'key' ORDER BY coalesce(("item" ->> 'primary')::boolean, false) DESC, "place")
		FROM jsonb_array_elements("repositories") WITH ORDINALITY AS listed("item", "place")
	), '[]'::jsonb) AS "keys"
	FROM "tickets"
) AS "keys"
WHERE "tickets"."id" = "keys"."id";
--> statement-breakpoint
-- An agent's job not over yet named the repositories it works in apart from the project's; its
-- payload's project now holds only those, as a claim would fill it in.
UPDATE "jobs" SET "payload" = jsonb_set("payload", '{project,repositories}', coalesce((
	SELECT jsonb_agg("item" ORDER BY "place")
	FROM jsonb_array_elements("payload" -> 'project' -> 'repositories') WITH ORDINALITY AS listed("item", "place")
	WHERE "payload" -> 'repositories' @> jsonb_build_array("item" -> 'key')
), '[]'::jsonb))
WHERE "state" IN ('queued', 'running', 'waiting_for_answer')
	AND jsonb_typeof("payload" -> 'repositories') = 'array'
	AND jsonb_typeof("payload" -> 'project' -> 'repositories') = 'array';
