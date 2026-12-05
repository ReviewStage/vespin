CREATE TABLE "workspace_unchecked_app_repository" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"repository" text NOT NULL,
	"unchecked_by_user_id" text,
	"unchecked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_unchecked_app_repository_organization_repository" ON "workspace_unchecked_app_repository" ("organization_id",lower("repository"));--> statement-breakpoint
ALTER TABLE "workspace_unchecked_app_repository" ADD CONSTRAINT "workspace_unchecked_app_repository_SImkNtQZnNu5_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "workspace_unchecked_app_repository" ADD CONSTRAINT "workspace_unchecked_app_repository_6tfkYyYP6cTW_fkey" FOREIGN KEY ("unchecked_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;