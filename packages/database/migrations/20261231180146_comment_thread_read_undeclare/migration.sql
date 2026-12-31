-- "comment_thread_read" is declared no longer: a comment thread's read marks are "read_state" rows of the kind
-- 'comment_thread'. The table stands one deployment longer, because the release before this one still reads and writes
-- it while this one migrates; a later release's migration drops it (apps/web/server/README.md, "Dropping a column").
-- It is no longer synced, so its capture goes now.
DROP TRIGGER IF EXISTS "app_sync_update" ON "comment_thread_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "comment_thread_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_comment_thread_read"();
--> statement-breakpoint
-- backfill: every mark is copied as it stands. One "read_state" already holds is newer and is left alone, so a second run writes nothing.
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
SELECT "user_id", 'comment_thread', "thread_id"::text, '', "read_through", "marked_unread"
FROM "comment_thread_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
