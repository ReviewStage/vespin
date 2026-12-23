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
			LOCK TABLE "public"."composer_draft", "public"."later_item", "public"."inbox_item", "public"."inbox_ranking", "public"."inbox_rank", "public"."reply_button", "public"."voice_call", "public"."native_call_key", "public"."push_device", "public"."live_activity", "public"."held_push", "public"."member_presence", "public"."composer_draft_clear", "public"."agent_read", "public"."task_read", "public"."inbox_item_read", "public"."thread_read", "public"."comment_thread_read", "public"."agent_message_reaction", "public"."manager_chat_reaction", "public"."manager_chat_pin", "public"."messages", "public"."inbox_message", "public"."inbox_message_version", "public"."inbox_message_alias", "public"."description_comment", "public"."description_comment_thread", "public"."description_comment_version", "public"."message_quote", "public"."red_pull_request_notice" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."composer_draft" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."composer_draft" RENAME TO "draft";
--> statement-breakpoint
ALTER TABLE "comms"."draft" RENAME CONSTRAINT "composer_draft_user_id_user_id_fkey" TO "draft_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."draft" RENAME CONSTRAINT "composer_draft_organization_id_organization_id_fkey" TO "draft_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."draft" RENAME CONSTRAINT "composer_draft_pkey" TO "draft_pkey";
--> statement-breakpoint
CREATE VIEW "public"."composer_draft" AS SELECT * FROM "comms"."draft";
--> statement-breakpoint
ALTER TABLE "public"."later_item" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."later_item" AS SELECT * FROM "comms"."later_item";
--> statement-breakpoint
ALTER TABLE "public"."inbox_item" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."inbox_item" RENAME CONSTRAINT "inbox_item_user_id_user_id_fk" TO "inbox_item_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."inbox_item" RENAME CONSTRAINT "inbox_item_plan_id_plan_id_fk" TO "inbox_item_task_id_task_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."inbox_item" AS SELECT * FROM "comms"."inbox_item";
--> statement-breakpoint
ALTER TABLE "public"."inbox_ranking" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."inbox_ranking" AS SELECT * FROM "comms"."inbox_ranking";
--> statement-breakpoint
ALTER TABLE "public"."inbox_rank" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."inbox_rank" AS SELECT * FROM "comms"."inbox_rank";
--> statement-breakpoint
ALTER TABLE "public"."reply_button" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."reply_button" AS SELECT * FROM "comms"."reply_button";
--> statement-breakpoint
ALTER TABLE "public"."voice_call" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."voice_call" AS SELECT * FROM "comms"."voice_call";
--> statement-breakpoint
ALTER TABLE "public"."native_call_key" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."native_call_key" RENAME CONSTRAINT "native_call_key_conversation_id_conversations_id_fkey" TO "native_call_key_conversation_id_conversation_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."native_call_key" AS SELECT * FROM "comms"."native_call_key";
--> statement-breakpoint
ALTER TABLE "public"."push_device" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."push_device" AS SELECT * FROM "comms"."push_device";
--> statement-breakpoint
ALTER TABLE "public"."live_activity" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."live_activity" AS SELECT * FROM "comms"."live_activity";
--> statement-breakpoint
ALTER TABLE "public"."held_push" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."held_push" AS SELECT * FROM "comms"."held_push";
--> statement-breakpoint
ALTER TABLE "public"."member_presence" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."member_presence" RENAME TO "presence";
--> statement-breakpoint
ALTER TABLE "comms"."presence" RENAME CONSTRAINT "member_presence_user_id_user_id_fkey" TO "presence_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."presence" RENAME CONSTRAINT "member_presence_pkey" TO "presence_pkey";
--> statement-breakpoint
CREATE VIEW "public"."member_presence" AS SELECT * FROM "comms"."presence";
--> statement-breakpoint
ALTER TABLE "public"."composer_draft_clear" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."composer_draft_clear" AS SELECT * FROM "comms"."composer_draft_clear";
--> statement-breakpoint
ALTER TABLE "public"."agent_read" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."agent_read" AS SELECT * FROM "comms"."agent_read";
--> statement-breakpoint
ALTER TABLE "public"."task_read" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."task_read" AS SELECT * FROM "comms"."task_read";
--> statement-breakpoint
ALTER TABLE "public"."inbox_item_read" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."inbox_item_read" AS SELECT * FROM "comms"."inbox_item_read";
--> statement-breakpoint
ALTER TABLE "public"."thread_read" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."thread_read" AS SELECT * FROM "comms"."thread_read";
--> statement-breakpoint
ALTER TABLE "public"."comment_thread_read" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."comment_thread_read" AS SELECT * FROM "comms"."comment_thread_read";
--> statement-breakpoint
ALTER TABLE "public"."agent_message_reaction" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."agent_message_reaction" AS SELECT * FROM "comms"."agent_message_reaction";
--> statement-breakpoint
ALTER TABLE "public"."manager_chat_reaction" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."manager_chat_reaction" AS SELECT * FROM "comms"."manager_chat_reaction";
--> statement-breakpoint
ALTER TABLE "public"."manager_chat_pin" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."manager_chat_pin" AS SELECT * FROM "comms"."manager_chat_pin";
--> statement-breakpoint
ALTER TABLE "public"."messages" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."messages" RENAME CONSTRAINT "messages_user_id_user_id_fk" TO "messages_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."messages" RENAME CONSTRAINT "messages_conversation_id_conversations_id_fk" TO "messages_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."messages" RENAME CONSTRAINT "messages_turn_id_turns_id_fk" TO "messages_turn_id_turn_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."messages" AS SELECT * FROM "comms"."messages";
--> statement-breakpoint
ALTER TABLE "public"."inbox_message" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."inbox_message" RENAME CONSTRAINT "inbox_message_turn_id_turns_id_fkey" TO "inbox_message_turn_id_turn_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."inbox_message" AS SELECT * FROM "comms"."inbox_message";
--> statement-breakpoint
ALTER VIEW "public"."inbox_message" ALTER COLUMN "seq" SET DEFAULT nextval('"comms"."inbox_message_seq_seq"');
--> statement-breakpoint
ALTER TABLE "public"."inbox_message_version" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."inbox_message_version" AS SELECT * FROM "comms"."inbox_message_version";
--> statement-breakpoint
ALTER TABLE "public"."inbox_message_alias" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."inbox_message_alias" AS SELECT * FROM "comms"."inbox_message_alias";
--> statement-breakpoint
ALTER TABLE "public"."description_comment" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment" RENAME CONSTRAINT "plan_comment_thread_id_plan_comment_thread_id_fkey" TO "description_comment_lvXNQeTWk2Ef_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment" RENAME CONSTRAINT "plan_comment_plan_id_plan_id_fkey" TO "description_comment_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment" RENAME CONSTRAINT "plan_comment_user_id_user_id_fkey" TO "description_comment_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment" RENAME CONSTRAINT "plan_comment_agent_id_agent_id_fkey" TO "description_comment_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment" RENAME CONSTRAINT "plan_comment_asked_agent_id_agent_id_fkey" TO "description_comment_asked_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment" RENAME CONSTRAINT "plan_comment_pkey" TO "description_comment_pkey";
--> statement-breakpoint
CREATE VIEW "public"."description_comment" AS SELECT * FROM "comms"."description_comment";
--> statement-breakpoint
ALTER TABLE "public"."description_comment_thread" SET SCHEMA "comms";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment_thread" RENAME CONSTRAINT "plan_comment_thread_plan_id_plan_id_fkey" TO "description_comment_thread_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "comms"."description_comment_thread" RENAME CONSTRAINT "plan_comment_thread_pkey" TO "description_comment_thread_pkey";
--> statement-breakpoint
CREATE VIEW "public"."description_comment_thread" AS SELECT * FROM "comms"."description_comment_thread";
--> statement-breakpoint
ALTER TABLE "public"."description_comment_version" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."description_comment_version" AS SELECT * FROM "comms"."description_comment_version";
--> statement-breakpoint
ALTER TABLE "public"."message_quote" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."message_quote" AS SELECT * FROM "comms"."message_quote";
--> statement-breakpoint
ALTER TABLE "public"."red_pull_request_notice" SET SCHEMA "comms";
--> statement-breakpoint
CREATE VIEW "public"."red_pull_request_notice" AS SELECT * FROM "comms"."red_pull_request_notice";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."inbox_thread_summary"(root_agent_id uuid, root_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
	WITH "reply" AS (
		SELECT
			"m"."chat_id" AS "id",
			"m"."seq",
			"m"."created_at",
			CASE "m"."author" WHEN 'member' THEN 'person' ELSE 'agent' END AS "kind",
			"m"."user_id",
			"m"."author_name",
			NOT ("m"."item_id" IS NOT NULL AND ("m"."answers" IS NOT NULL OR EXISTS (
				SELECT 1 FROM "comms"."inbox_item" "i" WHERE "i"."id" = "m"."item_id" AND "i"."answer_key" = "m"."client_key"
			))) AS "said",
			EXISTS (
				SELECT 1 FROM "comms"."inbox_item" "i" WHERE "i"."agent_id" = "m"."agent_id" AND "i"."key" = "m"."chat_id"
			) AS "asked"
		FROM "comms"."inbox_message" "m"
		WHERE "m"."agent_id" = "root_agent_id" AND "m"."thread_root" = "root_id"
	),
	"replier" AS (
		SELECT
			min("kind") AS "kind",
			min("user_id") AS "user_id",
			(array_agg("author_name" ORDER BY "seq" DESC))[1] AS "name",
			min("seq") AS "first",
			floor(extract(epoch FROM min("created_at")) * 1000)::float8 AS "first_at"
		FROM "reply"
		WHERE "said"
		GROUP BY CASE WHEN "kind" = 'agent' THEN '' ELSE coalesce("user_id", "author_name") END
	)
	SELECT CASE WHEN EXISTS (SELECT 1 FROM "reply") THEN jsonb_build_object(
		'count', (SELECT count(*) FROM "reply" WHERE "said"),
		'lastAt', (SELECT max("created_at") FROM "reply" WHERE "said"),
		'repliers', coalesce((
			SELECT jsonb_agg(jsonb_build_object('kind', "kind", 'userId', "user_id", 'name', "name", 'firstAt', "first_at") ORDER BY "first")
			FROM "replier"
		), '[]'::jsonb),
		'asked', coalesce((SELECT jsonb_agg("id" ORDER BY "seq") FROM "reply" WHERE "asked"), '[]'::jsonb)
	) END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."inbox_thread_summary_ask"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		PERFORM "inbox_thread_summary_keep"("m"."agent_id", "m"."thread_root") FROM "comms"."inbox_message" "m"
		WHERE "m"."agent_id" = OLD."agent_id" AND "m"."chat_id" = OLD."key" AND "m"."thread_root" IS NOT NULL;
	END IF;
	IF TG_OP = 'INSERT' THEN
		PERFORM "inbox_thread_summary_keep"("m"."agent_id", "m"."thread_root") FROM "comms"."inbox_message" "m"
		WHERE "m"."agent_id" = NEW."agent_id" AND "m"."chat_id" = NEW."key" AND "m"."thread_root" IS NOT NULL;
	ELSIF TG_OP = 'UPDATE' THEN
		IF (OLD."agent_id", OLD."key") IS DISTINCT FROM (NEW."agent_id", NEW."key") THEN
			PERFORM "inbox_thread_summary_keep"("m"."agent_id", "m"."thread_root") FROM "comms"."inbox_message" "m"
			WHERE "m"."agent_id" = NEW."agent_id" AND "m"."chat_id" = NEW."key" AND "m"."thread_root" IS NOT NULL;
		END IF;
		IF OLD."answer_key" IS DISTINCT FROM NEW."answer_key" THEN
			PERFORM "inbox_thread_summary_keep"("settled"."agent_id", "settled"."thread_root") FROM (
				SELECT DISTINCT "m"."agent_id", "m"."thread_root" FROM "comms"."inbox_message" "m"
				WHERE "m"."item_id" = NEW."id" AND "m"."client_key" IN (OLD."answer_key", NEW."answer_key") AND "m"."thread_root" IS NOT NULL
			) "settled";
		END IF;
	END IF;
	RETURN NULL;
END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."inbox_thread_summary_keep"(root_agent_id uuid, root_id text)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
DECLARE
	kept jsonb;
BEGIN
	PERFORM 1 FROM "comms"."inbox_message" WHERE "agent_id" = "root_agent_id" AND "chat_id" = "root_id" FOR NO KEY UPDATE;
	IF NOT FOUND THEN
		RETURN false;
	END IF;
	kept := "inbox_thread_summary"("root_agent_id", "root_id");
	UPDATE "comms"."inbox_message" SET "thread_summary" = kept
	WHERE "agent_id" = "root_agent_id" AND "chat_id" = "root_id" AND "thread_summary" IS DISTINCT FROM kept;
	RETURN true;
END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_chat_message"(of_agent uuid, of_thread text, reminded text)
 RETURNS uuid
 LANGUAGE sql
 STABLE
AS $function$
	SELECT "id" FROM "comms"."inbox_message" WHERE "agent_id" = "of_agent" AND "chat_id" = coalesce("reminded", "of_thread")
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_inbox_message"(of_item uuid, reminded text)
 RETURNS uuid
 LANGUAGE sql
 STABLE
AS $function$
	SELECT coalesce(
		(SELECT "id" FROM "comms"."inbox_message" WHERE "item_id" = "of_item" AND "id"::text = "reminded"),
		(SELECT "id" FROM "comms"."inbox_message" WHERE "item_id" = "of_item" ORDER BY "ask" IS NULL, "seq" LIMIT 1)
	)
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_inbox_stands"(read "comms"."inbox_item_read")
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
	SELECT "read"."remind_at" IS NOT NULL
		AND coalesce("read"."remind_through" >= "item"."updated_at", NOT "read"."marked_unread" AND "read"."read_through" >= "item"."updated_at")
	FROM "comms"."inbox_item" AS "item" WHERE "item"."id" = "read"."item_id"
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_release"(reader text, message uuid, was timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
	"remaining" timestamptz := "later_item_standing_remind_at"("reader", "message");
BEGIN
	IF "remaining" IS NULL THEN
		DELETE FROM "comms"."later_item" WHERE "user_id" = "reader" AND "message_id" = "message" AND "remind_at" = "was";
	ELSE
		UPDATE "comms"."later_item" SET "remind_at" = "remaining", "notified_at" = CASE WHEN "remaining" <= now() THEN now() END
		WHERE "user_id" = "reader" AND "message_id" = "message" AND "remind_at" = "was";
	END IF;
END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_remind"(reader text, message uuid, due timestamp with time zone)
 RETURNS void
 LANGUAGE sql
AS $function$
	INSERT INTO "comms"."later_item" ("user_id", "subject_kind", "message_id", "saved_at", "remind_at", "notified_at")
	SELECT "reader", 'message', "message", now(), "earliest"."remind_at", CASE WHEN "earliest"."remind_at" <= now() THEN now() END
	FROM (SELECT least("due", "later_item_standing_remind_at"("reader", "message")) AS "remind_at") AS "earliest"
	WHERE "message" IS NOT NULL AND "due" IS NOT NULL
	ON CONFLICT ("message_id", "user_id") WHERE "message_id" IS NOT NULL
	DO UPDATE SET "remind_at" = excluded."remind_at", "completed_at" = NULL, "notified_at" = excluded."notified_at"
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_standing_remind_at"(reader text, message uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
AS $function$
	SELECT min("standing"."remind_at") FROM (
		SELECT "read"."remind_at" FROM "comms"."inbox_message" AS "said"
		INNER JOIN "comms"."inbox_item_read" AS "read" ON "read"."item_id" = "said"."item_id" AND "read"."user_id" = "reader"
		WHERE "said"."id" = "message" AND "later_item_inbox_stands"("read")
			AND "later_item_inbox_message"("read"."item_id", "read"."remind_message_id") = "said"."id"
		UNION ALL
		SELECT "read"."remind_at" FROM "comms"."inbox_message" AS "said"
		INNER JOIN "comms"."thread_read" AS "read" ON "read"."user_id" = "reader" AND "read"."agent_id" = "said"."agent_id"
			AND coalesce("read"."remind_message_id", "read"."thread_id") = "said"."chat_id"
		WHERE "said"."id" = "message" AND "later_item_thread_stands"("read")
	) AS "standing"
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."later_item_thread_stands"(read "comms"."thread_read")
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
	SELECT "read"."thread_kind" = 'manager_chat' AND "read"."remind_at" IS NOT NULL
		AND "read"."remind_through" >= coalesce((
			SELECT max("reply"."created_at") FROM "comms"."inbox_message" AS "reply"
			WHERE "reply"."agent_id" = "read"."agent_id" AND "reply"."thread_root" = "read"."thread_id"
				AND NOT ("reply"."item_id" IS NOT NULL AND ("reply"."answers" IS NOT NULL OR EXISTS (
					SELECT 1 FROM "comms"."inbox_item" WHERE "inbox_item"."id" = "reply"."item_id" AND "inbox_item"."answer_key" = "reply"."client_key"
				)))
		), "root"."created_at")
		AND ("read"."remind_at" > now() OR "read"."read_through" IS NULL OR "read"."read_through" < "read"."remind_at")
	FROM "comms"."inbox_message" AS "root" WHERE "root"."agent_id" = "read"."agent_id" AND "root"."chat_id" = "read"."thread_id"
$function$;
