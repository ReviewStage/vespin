ALTER TABLE "agent" ADD COLUMN "fork_of" uuid;--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "fork_key" text;--> statement-breakpoint
CREATE INDEX "agent_fork_of" ON "agent" ("fork_of") WHERE "fork_of" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_live_fork" ON "agent" ("fork_of","fork_key") WHERE "fork_of" is not null and "archived_at" is null;--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_fork_of_agent_id_fkey" FOREIGN KEY ("fork_of") REFERENCES "agent"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_fork_keyed" CHECK (("fork_of" is null) = ("fork_key" is null));