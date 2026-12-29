CREATE TABLE "fork_checkpoint" (
	"version" uuid PRIMARY KEY,
	"manager_id" uuid NOT NULL,
	"follows" uuid,
	"turn_ids" uuid[] NOT NULL,
	"session" text,
	"published_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "checkpointed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "fork_checkpoint_manager" ON "fork_checkpoint" ("manager_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fork_checkpoint_current" ON "fork_checkpoint" ("manager_id") WHERE "published_at" is not null and "ended_at" is null;--> statement-breakpoint
ALTER TABLE "fork_checkpoint" ADD CONSTRAINT "fork_checkpoint_manager_id_agent_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "agent"("id") ON DELETE CASCADE;