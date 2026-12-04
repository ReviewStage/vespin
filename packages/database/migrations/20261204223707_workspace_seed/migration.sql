CREATE TABLE "workspace_seed" (
	"organization_id" text PRIMARY KEY,
	"provider" text NOT NULL,
	"base_snapshot_id" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"built_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "agent_started_from_snapshot" ON "agent" (("started_from"->>'snapshot')) WHERE ("started_from"->>'snapshot') is not null;--> statement-breakpoint
CREATE INDEX "agent_session_sandbox_snapshot" ON "agent_session_sandbox" ("snapshot_id") WHERE "snapshot_id" is not null;--> statement-breakpoint
ALTER TABLE "workspace_seed" ADD CONSTRAINT "workspace_seed_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;