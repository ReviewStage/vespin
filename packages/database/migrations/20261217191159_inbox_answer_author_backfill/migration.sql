-- backfill: a member's answer the thread backfill (20261023183614_inbox_item_pre_v5_threads) wrote with no author, because its item had been answered and then closed before answerers were kept, is named as its agent's starter where it was written before plans and their agents could be shared (#2133 and #2151, merged 2026-10-14 03:20 UTC), when the starter was the one account that could reach it, the rule 20261015012941_inbox_item_answered_by_backfill named answerers by. A later answer stays unnamed, and only nulls are filled, so a second run writes nothing.
UPDATE "inbox_message" SET "user_id" = "item"."user_id"
FROM "inbox_item" AS "item"
WHERE "inbox_message"."item_id" = "item"."id"
	AND "inbox_message"."id" = md5("item"."id"::text || ':answer')::uuid
	AND "inbox_message"."author" = 'member'
	AND "inbox_message"."user_id" IS NULL
	AND "inbox_message"."slack_author" IS NULL
	AND "inbox_message"."created_at" < '2026-10-14 03:20:08+00';
