-- backfill: an ask a Manager withdrew before its standing recorded withdrawnNote is given one, naming the reason row the same withdraw wrote: the one agent row in the ask's thread, kept as a chat reply, with no ask and no answers, written at the withdraw's own instant. An ask with no such row, or with more than one, is left as it stands, and an ask that already names its note is not read, so a second run writes nothing.
WITH "withdrawn" AS (
	SELECT "asked"."id", "asked"."item_id", ("asked"."ask" ->> 'withdrawnAt')::bigint AS "at"
	FROM "inbox_message" "asked"
	WHERE "asked"."ask" ->> 'status' = 'withdrawn'
		AND "asked"."ask" ? 'withdrawnReason'
		AND "asked"."ask" ? 'withdrawnAt'
		AND NOT "asked"."ask" ? 'withdrawnNote'
		AND "asked"."item_id" IS NOT NULL
),
"written" AS (
	SELECT "withdrawn"."id" AS "asked_id", min("note"."id"::text) AS "note_id", min("note"."chat_id") AS "chat_id", count(*) AS "rows"
	FROM "withdrawn"
	JOIN "inbox_message" "note" ON "note"."item_id" = "withdrawn"."item_id"
		AND "note"."author" = 'agent'
		AND "note"."ask" IS NULL
		AND "note"."answers" IS NULL
		AND "note"."chat_id" IS NOT NULL
		AND floor(extract(epoch FROM "note"."created_at") * 1000)::bigint = "withdrawn"."at"
	GROUP BY "withdrawn"."id"
)
UPDATE "inbox_message"
SET "ask" = "inbox_message"."ask" || jsonb_build_object('withdrawnNote', jsonb_build_object('id', "written"."note_id", 'chatId', "written"."chat_id"))
FROM "written"
WHERE "inbox_message"."id" = "written"."asked_id" AND "written"."rows" = 1;
