CREATE TABLE "memories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"body" text NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_project_id" uuid,
	"scope_repository_key" text,
	"scope_key" text NOT NULL,
	"status" text NOT NULL,
	"source_person_id" uuid,
	"source_person_name" text,
	"source_agent_name" text,
	"source_node_title" text,
	"source_ticket_id" uuid,
	"source_ticket_key" text,
	"source_project_id" uuid,
	"source_run" integer,
	"approved_by_id" uuid,
	"approved_by_name" text,
	"approved_at" timestamp (3) with time zone,
	"updated_by_id" uuid,
	"updated_by_name" text,
	"version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_pins" (
	"workspace_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"memory_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"pinned_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "memory_pins_ticket_id_memory_id_pk" PRIMARY KEY("ticket_id","memory_id")
);
--> statement-breakpoint
CREATE TABLE "memory_uses" (
	"workspace_id" uuid NOT NULL,
	"memory_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"how" text NOT NULL,
	"ticket_id" uuid,
	"ticket_key" text,
	"project_id" uuid,
	"agent_name" text,
	"node_title" text,
	"run" integer,
	"at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "memory_uses_memory_id_job_id_pk" PRIMARY KEY("memory_id","job_id")
);
--> statement-breakpoint
ALTER TABLE "memory_pins" ADD CONSTRAINT "memory_pins_memory_id_memories_id_fk" FOREIGN KEY ("memory_id") REFERENCES "public"."memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_uses" ADD CONSTRAINT "memory_uses_memory_id_memories_id_fk" FOREIGN KEY ("memory_id") REFERENCES "public"."memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "memories_workspace_id_scope_key_name_unique" ON "memories" USING btree ("workspace_id","scope_key","name");--> statement-breakpoint
CREATE INDEX "memories_source_ticket_id_idx" ON "memories" USING btree ("source_ticket_id");--> statement-breakpoint
CREATE INDEX "memory_uses_ticket_id_idx" ON "memory_uses" USING btree ("ticket_id");