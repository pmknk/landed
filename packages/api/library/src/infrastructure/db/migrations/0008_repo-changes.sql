CREATE TABLE "repo_changes" (
	"workspace_id" uuid NOT NULL,
	"repository_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"branch" text NOT NULL,
	"op" text NOT NULL,
	"state" text NOT NULL,
	"pr_url" text,
	"pr_number" integer,
	"worker_id" uuid NOT NULL,
	"commit" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "repo_changes_workspace_id_repository_id_kind_name_pk" PRIMARY KEY("workspace_id","repository_id","kind","name")
);
