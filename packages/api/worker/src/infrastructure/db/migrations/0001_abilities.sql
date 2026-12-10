ALTER TABLE "workers" ADD COLUMN "secret_names" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "github_cli" boolean DEFAULT false NOT NULL;