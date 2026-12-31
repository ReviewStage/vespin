-- no-transaction
-- backfill: 9,443 rows on 2026-12-31, so one statement. Sync watches "organization_id" only from the next migration, so
-- this wakes no client.
UPDATE "task_page_version" SET "organization_id" = "workspace_id" WHERE "organization_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "task_page_version_organization_id_not_null";
--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "task_page_version_organization_id_organization_id_fkey";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_page_version_organization";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_page_version_organization" ON "task_page_version" ("organization_id");
