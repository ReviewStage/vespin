-- "workspace_preference" is declared no longer, and nothing reads or writes it. Its Vespin Sync capture goes with the
-- declaration; the next release's migration drops the table (apps/web/server/README.md, "Dropping a column").
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_preference";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_workspace_preference"();
