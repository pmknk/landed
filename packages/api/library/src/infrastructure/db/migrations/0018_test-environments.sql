ALTER TABLE "global_skills" ADD COLUMN "environment" jsonb;--> statement-breakpoint
ALTER TABLE "repo_skills" ADD COLUMN "environment" jsonb;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "extra_frontmatter" text DEFAULT '' NOT NULL;