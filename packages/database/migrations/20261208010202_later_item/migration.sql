LOCK TABLE "user", "inbox_message", "inbox_item_read", "thread_read" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "later_item";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "later_item";
--> statement-breakpoint
CREATE TABLE "later_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"subject_kind" text NOT NULL,
	"message_id" uuid,
	"saved_at" timestamp with time zone NOT NULL,
	"remind_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"notified_at" timestamp with time zone,
	CONSTRAINT "later_item_kind" CHECK ("subject_kind" in ('message')),
	CONSTRAINT "later_item_subject" CHECK (num_nonnulls("message_id") = 1 and ("subject_kind" = 'message') = ("message_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "later_item_message" ON "later_item" ("message_id","user_id") WHERE "message_id" is not null;--> statement-breakpoint
CREATE INDEX "later_item_user" ON "later_item" ("user_id");--> statement-breakpoint
CREATE INDEX "later_item_due" ON "later_item" ("remind_at") WHERE "remind_at" is not null and "completed_at" is null and "notified_at" is null;--> statement-breakpoint
ALTER TABLE "later_item" ADD CONSTRAINT "later_item_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "later_item" ADD CONSTRAINT "later_item_message_id_inbox_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_inbox_message"("of_item" uuid, "reminded" text) RETURNS uuid LANGUAGE sql STABLE AS $$
	SELECT coalesce(
		(SELECT "id" FROM "inbox_message" WHERE "item_id" = "of_item" AND "id"::text = "reminded"),
		(SELECT "id" FROM "inbox_message" WHERE "item_id" = "of_item" ORDER BY "ask" IS NULL, "seq" LIMIT 1)
	)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_chat_message"("of_agent" uuid, "of_thread" text, "reminded" text) RETURNS uuid LANGUAGE sql STABLE AS $$
	SELECT "id" FROM "inbox_message" WHERE "agent_id" = "of_agent" AND "chat_id" = coalesce("reminded", "of_thread")
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_inbox_stands"("read" "inbox_item_read") RETURNS boolean LANGUAGE sql STABLE AS $$
	SELECT "read"."remind_at" IS NOT NULL
		AND coalesce("read"."remind_through" >= "item"."updated_at", NOT "read"."marked_unread" AND "read"."read_through" >= "item"."updated_at")
	FROM "inbox_item" AS "item" WHERE "item"."id" = "read"."item_id"
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_thread_stands"("read" "thread_read") RETURNS boolean LANGUAGE sql STABLE AS $$
	SELECT "read"."thread_kind" = 'manager_chat' AND "read"."remind_at" IS NOT NULL
		AND "read"."remind_through" >= coalesce((
			SELECT max("reply"."created_at") FROM "inbox_message" AS "reply"
			WHERE "reply"."agent_id" = "read"."agent_id" AND "reply"."thread_root" = "read"."thread_id"
				AND NOT ("reply"."item_id" IS NOT NULL AND ("reply"."answers" IS NOT NULL OR EXISTS (
					SELECT 1 FROM "inbox_item" WHERE "inbox_item"."id" = "reply"."item_id" AND "inbox_item"."answer_key" = "reply"."client_key"
				)))
		), "root"."created_at")
		AND ("read"."remind_at" > now() OR "read"."read_through" IS NULL OR "read"."read_through" < "read"."remind_at")
	FROM "inbox_message" AS "root" WHERE "root"."agent_id" = "read"."agent_id" AND "root"."chat_id" = "read"."thread_id"
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_standing_remind_at"("reader" text, "message" uuid) RETURNS timestamptz LANGUAGE sql STABLE AS $$
	SELECT min("standing"."remind_at") FROM (
		SELECT "read"."remind_at" FROM "inbox_message" AS "said"
		INNER JOIN "inbox_item_read" AS "read" ON "read"."item_id" = "said"."item_id" AND "read"."user_id" = "reader"
		WHERE "said"."id" = "message" AND "later_item_inbox_stands"("read")
			AND "later_item_inbox_message"("read"."item_id", "read"."remind_message_id") = "said"."id"
		UNION ALL
		SELECT "read"."remind_at" FROM "inbox_message" AS "said"
		INNER JOIN "thread_read" AS "read" ON "read"."user_id" = "reader" AND "read"."agent_id" = "said"."agent_id"
			AND coalesce("read"."remind_message_id", "read"."thread_id") = "said"."chat_id"
		WHERE "said"."id" = "message" AND "later_item_thread_stands"("read")
	) AS "standing"
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_remind"("reader" text, "message" uuid, "due" timestamptz) RETURNS void LANGUAGE sql AS $$
	INSERT INTO "later_item" ("user_id", "subject_kind", "message_id", "saved_at", "remind_at", "notified_at")
	SELECT "reader", 'message', "message", now(), "earliest"."remind_at", CASE WHEN "earliest"."remind_at" <= now() THEN now() END
	FROM (SELECT least("due", "later_item_standing_remind_at"("reader", "message")) AS "remind_at") AS "earliest"
	WHERE "message" IS NOT NULL AND "due" IS NOT NULL
	ON CONFLICT ("message_id", "user_id") WHERE "message_id" IS NOT NULL
	DO UPDATE SET "remind_at" = excluded."remind_at", "completed_at" = NULL, "notified_at" = excluded."notified_at"
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "later_item_release"("reader" text, "message" uuid, "was" timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
	"remaining" timestamptz := "later_item_standing_remind_at"("reader", "message");
BEGIN
	IF "remaining" IS NULL THEN
		DELETE FROM "later_item" WHERE "user_id" = "reader" AND "message_id" = "message" AND "remind_at" = "was";
	ELSE
		UPDATE "later_item" SET "remind_at" = "remaining", "notified_at" = CASE WHEN "remaining" <= now() THEN now() END
		WHERE "user_id" = "reader" AND "message_id" = "message" AND "remind_at" = "was";
	END IF;
END
$$;
--> statement-breakpoint
INSERT INTO "later_item" ("user_id", "subject_kind", "message_id", "saved_at", "remind_at", "notified_at")
SELECT "standing"."user_id", 'message', "standing"."message_id", now(), min("standing"."remind_at"),
	CASE WHEN min("standing"."remind_at") <= now() THEN now() END
FROM (
	SELECT "read"."user_id", "later_item_inbox_message"("read"."item_id", "read"."remind_message_id") AS "message_id", "read"."remind_at"
	FROM "inbox_item_read" AS "read"
	WHERE "read"."remind_at" IS NOT NULL AND "later_item_inbox_stands"("read")
	UNION ALL
	SELECT "read"."user_id", "later_item_chat_message"("read"."agent_id", "read"."thread_id", "read"."remind_message_id"), "read"."remind_at"
	FROM "thread_read" AS "read"
	WHERE "read"."remind_at" IS NOT NULL AND "later_item_thread_stands"("read")
) AS "standing"
WHERE "standing"."message_id" IS NOT NULL
GROUP BY "standing"."message_id", "standing"."user_id"
ON CONFLICT ("message_id", "user_id") WHERE "message_id" IS NOT NULL DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "inbox_item_read_later_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	"moved_to" uuid := CASE WHEN NEW."remind_at" IS NOT NULL THEN "later_item_inbox_message"(NEW."item_id", NEW."remind_message_id") END;
	"moved_from" uuid := CASE WHEN TG_OP = 'UPDATE' AND OLD."remind_at" IS NOT NULL THEN "later_item_inbox_message"(OLD."item_id", OLD."remind_message_id") END;
BEGIN
	IF "moved_from" IS NOT NULL AND "moved_from" IS DISTINCT FROM "moved_to" THEN
		PERFORM "later_item_release"(OLD."user_id", "moved_from", OLD."remind_at");
	END IF;
	PERFORM "later_item_remind"(NEW."user_id", "moved_to", NEW."remind_at");
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "inbox_item_read_later_mirror_write" AFTER INSERT ON "inbox_item_read" FOR EACH ROW WHEN (NEW."remind_at" IS NOT NULL) EXECUTE FUNCTION "inbox_item_read_later_mirror"();
--> statement-breakpoint
CREATE TRIGGER "inbox_item_read_later_mirror_update" AFTER UPDATE ON "inbox_item_read" FOR EACH ROW WHEN ((OLD."remind_at", OLD."remind_through", OLD."remind_message_id") IS DISTINCT FROM (NEW."remind_at", NEW."remind_through", NEW."remind_message_id")) EXECUTE FUNCTION "inbox_item_read_later_mirror"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "thread_read_later_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	"moved_to" uuid := CASE WHEN NEW."remind_at" IS NOT NULL THEN "later_item_chat_message"(NEW."agent_id", NEW."thread_id", NEW."remind_message_id") END;
	"moved_from" uuid := CASE WHEN TG_OP = 'UPDATE' AND OLD."remind_at" IS NOT NULL THEN "later_item_chat_message"(OLD."agent_id", OLD."thread_id", OLD."remind_message_id") END;
BEGIN
	IF "moved_from" IS NOT NULL AND "moved_from" IS DISTINCT FROM "moved_to" THEN
		PERFORM "later_item_release"(OLD."user_id", "moved_from", OLD."remind_at");
	END IF;
	PERFORM "later_item_remind"(NEW."user_id", "moved_to", NEW."remind_at");
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "thread_read_later_mirror_write" AFTER INSERT ON "thread_read" FOR EACH ROW WHEN (NEW."remind_at" IS NOT NULL) EXECUTE FUNCTION "thread_read_later_mirror"();
--> statement-breakpoint
CREATE TRIGGER "thread_read_later_mirror_update" AFTER UPDATE ON "thread_read" FOR EACH ROW WHEN ((OLD."remind_at", OLD."remind_through", OLD."remind_message_id") IS DISTINCT FROM (NEW."remind_at", NEW."remind_through", NEW."remind_message_id")) EXECUTE FUNCTION "thread_read_later_mirror"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_later_item"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('account-inbox', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('account-inbox', NEW."user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'later_item',
		(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
		coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
	FOR sync_topic IN
		SELECT DISTINCT "value" FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL ORDER BY "value"
	LOOP
		IF sync_batch <> '' AND octet_length('{"t":[' || sync_batch || ',' || sync_topic::text || '],"x":"' || sync_txid || '"}') >= 8000 THEN
			PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
			sync_batch := '';
		END IF;
		sync_batch := CASE WHEN sync_batch = '' THEN sync_topic::text ELSE sync_batch || ',' || sync_topic::text END;
	END LOOP;
	IF sync_batch <> '' THEN
		PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
	END IF;
	RETURN NULL;
END
$app_sync$;
--> statement-breakpoint
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "later_item" FOR EACH ROW EXECUTE FUNCTION "app_sync_later_item"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "later_item" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."subject_kind" IS DISTINCT FROM NEW."subject_kind" OR OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."saved_at" IS DISTINCT FROM NEW."saved_at" OR OLD."remind_at" IS DISTINCT FROM NEW."remind_at" OR OLD."completed_at" IS DISTINCT FROM NEW."completed_at" OR OLD."notified_at" IS DISTINCT FROM NEW."notified_at") EXECUTE FUNCTION "app_sync_later_item"();
