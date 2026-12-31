-- backfill: copies every Inbox item mark into "read_state", which this release reads and writes instead. A mark
-- already there only moves forward, and one set unread by hand on either side is left alone, so a second run writes
-- nothing. "inbox_item_read" is declared no longer, but the table stays one deployment longer, because the release
-- before this one still reads and writes it while this one migrates (apps/web/server/README.md, "Dropping a column").
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
SELECT "user_id", 'inbox_item', "item_id"::text, '', "read_through", "marked_unread"
FROM "inbox_item_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE
SET "read_through" = excluded."read_through"
WHERE NOT "read_state"."marked_unread"
	AND NOT excluded."marked_unread"
	AND ("read_state"."read_through" IS NULL OR "read_state"."read_through" < excluded."read_through");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "inbox_item_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "inbox_item_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_item_read"();
