CREATE TABLE "workspace_sandbox_provider" (
	"organization_id" text PRIMARY KEY,
	"provider" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_sandbox_provider_cloud" CHECK ("provider" <> 'host')
);
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN IF NOT EXISTS "sandbox_provider" text;--> statement-breakpoint
ALTER TABLE "workspace_sandbox_provider" ADD CONSTRAINT "workspace_sandbox_provider_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
UPDATE "agent" SET "sandbox_provider" = coalesce((
	SELECT "agent_session_sandbox"."provider" FROM "agent_session_sandbox"
	WHERE "agent_session_sandbox"."agent_id" = "agent"."id"
	AND "agent_session_sandbox"."provider" IN ('vercel')
	ORDER BY "agent_session_sandbox"."recorded_at" DESC
	LIMIT 1
), 'vercel') WHERE "machine" = 'vercel' AND "sandbox_provider" IS NULL;
