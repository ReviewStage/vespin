-- "repository_pin" is declared no longer, so its sync capture goes. The table stays: this release reads and writes it
-- nowhere, but the release before it still does while this one migrates. The next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column").
DROP TRIGGER IF EXISTS "app_sync_write" ON "repository_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "repository_pin";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_repository_pin"();
