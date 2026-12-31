-- no-transaction
-- backfill: 9,456 rows on 2026-12-31. Sync's update trigger compares each row's "html", 0.5 GB in all, so one statement
-- held every row's lock for 20 s on a copy of production, and this commits every 250 rows. Sync watches
-- "organization_id" only from the next migration, so it wakes no client.
DO $$
BEGIN
	LOOP
		UPDATE "task_page_version" SET "organization_id" = "workspace_id"
		WHERE "id" IN (SELECT "id" FROM "task_page_version" WHERE "organization_id" IS NULL LIMIT 250);
		EXIT WHEN NOT FOUND;
		COMMIT;
	END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "task_page_version_organization_id_not_null";
--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "task_page_version_organization_id_organization_id_fkey";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_page_version_organization";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_page_version_organization" ON "task_page_version" ("organization_id");
