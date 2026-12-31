-- "thread_read" is declared no longer: its marks move to "read_state", and this release reads and writes them there.
-- A mark "read_state" already holds is kept as it is, so a second run writes nothing over it. "read_state" was empty
-- until now, so it is analyzed for a mark to be looked up by its whole key at once.
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread", "done_through")
SELECT "user_id", 'manager_chat_thread', "agent_id"::text, "thread_id", "read_through", "marked_unread", "done_through"
FROM "thread_read"
WHERE "thread_kind" = 'manager_chat'
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
ANALYZE "read_state";
--> statement-breakpoint
-- The table stays one deployment longer, because the release before this one still uses it while this one migrates; the
-- next release's migration drops it (apps/web/server/README.md, "Dropping a column"). It is no longer synced, so its
-- capture goes now: a mark the release still serving makes wakes no reader.
DROP TRIGGER IF EXISTS "app_sync_update" ON "thread_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "thread_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_thread_read"();
