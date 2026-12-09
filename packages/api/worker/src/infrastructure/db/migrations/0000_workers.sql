CREATE TABLE "workers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"last_seen_at" timestamp (3) with time zone,
	"hostname" text,
	"os" text,
	"version" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workers_token_hash_unique" ON "workers" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "workers_workspace_id_created_at_idx" ON "workers" USING btree ("workspace_id","created_at");