SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "inbox_message", "inbox_item", "attachment", "later_item", "manager_chat_reaction", "manager_chat_pin", "inbox_item_read", "sync_log" IN ROW EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
CREATE TABLE "inbox_message_alias" (
	"twin_id" uuid PRIMARY KEY,
	"message_id" uuid NOT NULL
);
--> statement-breakpoint
INSERT INTO "inbox_message_alias" ("twin_id", "message_id")
SELECT DISTINCT ON ("item"."id") "twin"."id", "chat"."id"
FROM "inbox_item" "item"
JOIN "inbox_message" "chat"
	ON "chat"."agent_id" = "item"."agent_id" AND "chat"."chat_id" = "item"."key" AND "chat"."item_id" IS NULL
JOIN "inbox_message" "twin"
	ON "twin"."item_id" = "item"."id" AND "twin"."agent_id" IS NULL AND "twin"."author" = 'agent' AND "twin"."ask" IS NOT NULL
ORDER BY "item"."id", "twin"."created_at", "twin"."id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
SELECT "twin"."id" FROM "inbox_message" "twin"
WHERE "twin"."id" IN (SELECT "twin_id" FROM "inbox_message_alias")
FOR UPDATE;
--> statement-breakpoint
UPDATE "inbox_message" "chat"
SET "item_id" = "twin"."item_id",
	"ask" = "twin"."ask",
	"addressee_id" = "twin"."addressee_id",
	"slack_dm" = coalesce("chat"."slack_dm", "twin"."slack_dm")
FROM "inbox_message_alias" "alias"
JOIN "inbox_message" "twin" ON "twin"."id" = "alias"."twin_id"
WHERE "chat"."id" = "alias"."message_id" AND "chat"."item_id" IS NULL;
--> statement-breakpoint
UPDATE "attachment"
SET "inbox_message_id" = "alias"."message_id"
FROM "inbox_message_alias" "alias"
WHERE "attachment"."inbox_message_id" = "alias"."twin_id";
--> statement-breakpoint
UPDATE "inbox_item"
SET "open_ask_message_id" = "alias"."message_id"
FROM "inbox_message_alias" "alias"
WHERE "inbox_item"."open_ask_message_id" = "alias"."twin_id";
--> statement-breakpoint
UPDATE "inbox_item_read"
SET "remind_message_id" = "alias"."message_id"::text
FROM "inbox_message_alias" "alias"
WHERE "inbox_item_read"."remind_message_id" = "alias"."twin_id"::text;
--> statement-breakpoint
DELETE FROM "later_item" "twin_later"
USING "inbox_message_alias" "alias"
WHERE "twin_later"."message_id" = "alias"."twin_id"
	AND EXISTS (
		SELECT 1 FROM "later_item" "kept"
		WHERE "kept"."message_id" = "alias"."message_id" AND "kept"."user_id" = "twin_later"."user_id"
	);
--> statement-breakpoint
UPDATE "later_item"
SET "message_id" = "alias"."message_id"
FROM "inbox_message_alias" "alias"
WHERE "later_item"."message_id" = "alias"."twin_id";
--> statement-breakpoint
DELETE FROM "manager_chat_reaction" "twin_mark"
USING "inbox_message_alias" "alias", "inbox_message" "chat"
WHERE "twin_mark"."inbox_message_id" = "alias"."twin_id"
	AND "chat"."id" = "alias"."message_id"
	AND EXISTS (
		SELECT 1 FROM "manager_chat_reaction" "kept"
		WHERE ("kept"."inbox_message_id" = "chat"."id" OR ("kept"."agent_id" = "chat"."agent_id" AND "kept"."message_id" = "chat"."chat_id"))
			AND "kept"."kind" = "twin_mark"."kind"
			AND "kept"."reactor_user_id" IS NOT DISTINCT FROM "twin_mark"."reactor_user_id"
	);
--> statement-breakpoint
UPDATE "manager_chat_reaction"
SET "inbox_message_id" = "chat"."id", "agent_id" = "chat"."agent_id", "message_id" = "chat"."chat_id"
FROM "inbox_message_alias" "alias"
JOIN "inbox_message" "chat" ON "chat"."id" = "alias"."message_id"
WHERE "manager_chat_reaction"."inbox_message_id" = "alias"."twin_id";
--> statement-breakpoint
DELETE FROM "manager_chat_pin" "twin_pin"
USING "inbox_message_alias" "alias", "inbox_message" "chat"
WHERE "twin_pin"."inbox_message_id" = "alias"."twin_id"
	AND "chat"."id" = "alias"."message_id"
	AND EXISTS (
		SELECT 1 FROM "manager_chat_pin" "kept"
		WHERE "kept"."inbox_message_id" = "chat"."id" OR ("kept"."agent_id" = "chat"."agent_id" AND "kept"."message_id" = "chat"."chat_id")
	);
--> statement-breakpoint
UPDATE "manager_chat_pin"
SET "inbox_message_id" = "chat"."id", "agent_id" = "chat"."agent_id", "message_id" = "chat"."chat_id"
FROM "inbox_message_alias" "alias"
JOIN "inbox_message" "chat" ON "chat"."id" = "alias"."message_id"
WHERE "manager_chat_pin"."inbox_message_id" = "alias"."twin_id";
--> statement-breakpoint
UPDATE "inbox_message"
SET "answers" = jsonb_set("inbox_message"."answers", '{ask}', to_jsonb("alias"."message_id"::text))
FROM "inbox_message_alias" "alias"
WHERE "inbox_message"."answers" ->> 'ask' = "alias"."twin_id"::text;
--> statement-breakpoint
DELETE FROM "inbox_message" "twin"
USING "inbox_message_alias" "alias"
WHERE "twin"."id" = "alias"."twin_id";
