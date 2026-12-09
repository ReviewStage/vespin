UPDATE "later_item" SET "completed_at" = now()
WHERE "remind_at" IS NULL
	AND "completed_at" IS NULL
	AND "message_id" IN (SELECT "open_ask_message_id" FROM "inbox_item" WHERE "open_ask_message_id" IS NOT NULL);
