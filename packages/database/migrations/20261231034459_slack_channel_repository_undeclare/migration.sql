-- "slack_channel_repository" is no longer declared or captured by Sync. No code reads or writes it.
-- The table itself is dropped by a later release's migration
-- (apps/web/server/README.md, "Dropping a column ... takes two deployments").
SET LOCAL lock_timeout = '2s';
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "slack_channel_repository";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "slack_channel_repository";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_slack_channel_repository"();
