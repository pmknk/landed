ALTER TABLE "workers" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "show_global_skills" boolean DEFAULT false NOT NULL;