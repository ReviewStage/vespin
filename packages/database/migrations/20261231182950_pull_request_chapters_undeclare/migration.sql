-- "pull_request_chapters" is declared no longer, and this release reads and writes it nowhere, but the release before it
-- still does while this one migrates, so the table stays. Only its sync triggers go: no declaration renders them now, and
-- without them that release answers new chapters on its next look instead of at once. The next release's migration drops
-- the table (apps/web/server/README.md, "Dropping a column").
DROP TRIGGER IF EXISTS "app_sync_update" ON "pull_request_chapters";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "pull_request_chapters";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_pull_request_chapters"();
