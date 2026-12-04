CREATE TABLE "workspace_seed" (
	"organization_id" text PRIMARY KEY,
	"provider" text NOT NULL,
	"base_snapshot_id" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"built_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_seed" ADD CONSTRAINT "workspace_seed_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;