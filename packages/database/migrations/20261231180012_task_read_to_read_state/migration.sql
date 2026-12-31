-- backfill: "read_state" holds each member's read mark on a task from this release on, so "task_read"'s marks are
-- copied into it. A mark already there is newer and is kept, so a second run writes nothing.
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
SELECT "user_id", 'task', "task_id"::text, '', "read_through", "marked_unread"
FROM "task_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
-- "task_read" is declared and synced no longer, but the release before this one still reads and writes it while this
-- one migrates. A later release's migration drops it (apps/web/server/README.md, "Dropping a column").
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_task_read"();
