-- backfill: before every mark on a Manager's ask moved its thread's too, a member could have read an ask whose thread still read as new to them. Each thread is given its member's furthest read of its asks, no further than the ask itself, so a reply after it stays new. A mark only moves forward, and a thread the member marked unread by hand, itself or any ask in it, is left alone, so a second run writes nothing.
INSERT INTO "thread_read" ("user_id", "agent_id", "thread_kind", "thread_id", "read_through")
SELECT
	"inbox_item_read"."user_id",
	"inbox_item"."agent_id",
	'manager_chat',
	coalesce("asked"."thread_root", "asked"."chat_id"),
	max(least("inbox_item_read"."read_through", "asked"."created_at")) FILTER (WHERE "inbox_item_read"."read_through" IS NOT NULL)
FROM "inbox_item_read"
JOIN "inbox_item" ON "inbox_item"."id" = "inbox_item_read"."item_id"
JOIN "agent" ON "agent"."id" = "inbox_item"."agent_id" AND "agent"."kind" = 'manager'
JOIN "inbox_message" AS "asked" ON "asked"."agent_id" = "inbox_item"."agent_id" AND "asked"."chat_id" = "inbox_item"."key" AND "asked"."item_id" = "inbox_item"."id"
GROUP BY 1, 2, 4
HAVING count("inbox_item_read"."read_through") > 0 AND NOT bool_or("inbox_item_read"."marked_unread")
ON CONFLICT ("user_id", "agent_id", "thread_kind", "thread_id") DO UPDATE
SET "read_through" = excluded."read_through"
WHERE NOT "thread_read"."marked_unread"
	AND ("thread_read"."read_through" IS NULL OR "thread_read"."read_through" < excluded."read_through");
