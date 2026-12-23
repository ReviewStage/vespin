CREATE TABLE "workspace_app_repository" (
	"organization_id" text,
	"repository_id" bigint,
	"checked_by_user_id" text,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workspace_app_repository_pkey" PRIMARY KEY("organization_id","repository_id")
);
--> statement-breakpoint
ALTER TABLE "github_installation" ADD COLUMN "opt_out" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_app_repository" ADD CONSTRAINT "workspace_app_repository_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "workspace_app_repository" ADD CONSTRAINT "workspace_app_repository_checked_by_user_id_user_id_fkey" FOREIGN KEY ("checked_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;