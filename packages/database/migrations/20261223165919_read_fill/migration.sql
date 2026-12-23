DROP TRIGGER IF EXISTS "app_sync_update" ON "read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "read";
--> statement-breakpoint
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
			LOCK TABLE "agent_read", "comment_thread_read", "inbox_item_read", "task_read", "thread_read" IN SHARE ROW EXCLUSIVE MODE;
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
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
INSERT INTO "read" ("user_id", "agent_id", "read_through", "marked_unread")
SELECT "user_id", "agent_id", "read_through", "marked_unread" FROM "agent_read"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "read" ("user_id", "task_id", "read_through", "marked_unread")
SELECT "user_id", "task_id", "read_through", "marked_unread" FROM "task_read"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "read" ("user_id", "inbox_item_id", "read_through", "marked_unread")
SELECT "user_id", "item_id", "read_through", "marked_unread" FROM "inbox_item_read"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "read" ("user_id", "comment_thread_id", "read_through", "marked_unread")
SELECT "user_id", "thread_id", "read_through", "marked_unread" FROM "comment_thread_read"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "read" ("user_id", "agent_id", "thread_root_message_id", "read_through", "marked_unread", "done_through")
SELECT "thread_read"."user_id", "thread_read"."agent_id", "root"."id", "thread_read"."read_through", "thread_read"."marked_unread", "thread_read"."done_through"
FROM "thread_read"
INNER JOIN "inbox_message" AS "root" ON "root"."agent_id" = "thread_read"."agent_id" AND "root"."chat_id" = "thread_read"."thread_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "read_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_TABLE_NAME = 'agent_read' THEN
		INSERT INTO "read" ("user_id", "agent_id", "read_through", "marked_unread")
		VALUES (NEW."user_id", NEW."agent_id", NEW."read_through", NEW."marked_unread")
		ON CONFLICT ("user_id", "agent_id") WHERE "agent_id" IS NOT NULL AND "thread_root_message_id" IS NULL
		DO UPDATE SET "read_through" = CASE WHEN OLD."read_through" IS DISTINCT FROM NEW."read_through" THEN excluded."read_through" ELSE "read"."read_through" END, "marked_unread" = CASE WHEN OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" THEN excluded."marked_unread" ELSE "read"."marked_unread" END;
	ELSIF TG_TABLE_NAME = 'task_read' THEN
		INSERT INTO "read" ("user_id", "task_id", "read_through", "marked_unread")
		VALUES (NEW."user_id", NEW."task_id", NEW."read_through", NEW."marked_unread")
		ON CONFLICT ("user_id", "task_id") WHERE "task_id" IS NOT NULL
		DO UPDATE SET "read_through" = CASE WHEN OLD."read_through" IS DISTINCT FROM NEW."read_through" THEN excluded."read_through" ELSE "read"."read_through" END, "marked_unread" = CASE WHEN OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" THEN excluded."marked_unread" ELSE "read"."marked_unread" END;
	ELSIF TG_TABLE_NAME = 'inbox_item_read' THEN
		INSERT INTO "read" ("user_id", "inbox_item_id", "read_through", "marked_unread")
		VALUES (NEW."user_id", NEW."item_id", NEW."read_through", NEW."marked_unread")
		ON CONFLICT ("user_id", "inbox_item_id") WHERE "inbox_item_id" IS NOT NULL
		DO UPDATE SET "read_through" = CASE WHEN OLD."read_through" IS DISTINCT FROM NEW."read_through" THEN excluded."read_through" ELSE "read"."read_through" END, "marked_unread" = CASE WHEN OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" THEN excluded."marked_unread" ELSE "read"."marked_unread" END;
	ELSIF TG_TABLE_NAME = 'comment_thread_read' THEN
		INSERT INTO "read" ("user_id", "comment_thread_id", "read_through", "marked_unread")
		VALUES (NEW."user_id", NEW."thread_id", NEW."read_through", NEW."marked_unread")
		ON CONFLICT ("user_id", "comment_thread_id") WHERE "comment_thread_id" IS NOT NULL
		DO UPDATE SET "read_through" = CASE WHEN OLD."read_through" IS DISTINCT FROM NEW."read_through" THEN excluded."read_through" ELSE "read"."read_through" END, "marked_unread" = CASE WHEN OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" THEN excluded."marked_unread" ELSE "read"."marked_unread" END;
	ELSIF TG_TABLE_NAME = 'thread_read' THEN
		INSERT INTO "read" ("user_id", "agent_id", "thread_root_message_id", "read_through", "marked_unread", "done_through")
		SELECT NEW."user_id", NEW."agent_id", "root"."id", NEW."read_through", NEW."marked_unread", NEW."done_through"
		FROM "inbox_message" AS "root" WHERE "root"."agent_id" = NEW."agent_id" AND "root"."chat_id" = NEW."thread_id"
		ON CONFLICT ("user_id", "thread_root_message_id") WHERE "thread_root_message_id" IS NOT NULL
		DO UPDATE SET "read_through" = CASE WHEN OLD."read_through" IS DISTINCT FROM NEW."read_through" THEN excluded."read_through" ELSE "read"."read_through" END, "marked_unread" = CASE WHEN OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" THEN excluded."marked_unread" ELSE "read"."marked_unread" END, "done_through" = CASE WHEN OLD."done_through" IS DISTINCT FROM NEW."done_through" THEN excluded."done_through" ELSE "read"."done_through" END;
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "read_mirror" AFTER INSERT OR UPDATE ON "agent_read" FOR EACH ROW EXECUTE FUNCTION "read_mirror"();
--> statement-breakpoint
CREATE TRIGGER "read_mirror" AFTER INSERT OR UPDATE ON "task_read" FOR EACH ROW EXECUTE FUNCTION "read_mirror"();
--> statement-breakpoint
CREATE TRIGGER "read_mirror" AFTER INSERT OR UPDATE ON "inbox_item_read" FOR EACH ROW EXECUTE FUNCTION "read_mirror"();
--> statement-breakpoint
CREATE TRIGGER "read_mirror" AFTER INSERT OR UPDATE ON "comment_thread_read" FOR EACH ROW EXECUTE FUNCTION "read_mirror"();
--> statement-breakpoint
CREATE TRIGGER "read_mirror" AFTER INSERT OR UPDATE ON "thread_read" FOR EACH ROW EXECUTE FUNCTION "read_mirror"();
--> statement-breakpoint
INSERT INTO "sync_log" ("txid", "at", "table_name", "key", "topics")
SELECT "logged"."txid", "logged"."at", "subject"."new_name", "moved"."key", "logged"."topics"
FROM "sync_log" AS "logged"
INNER JOIN (VALUES
	('agent_read', 'agent_id', 'agent_id', 'read.agent_id'),
	('task_read', 'task_id', 'task_id', 'read.task_id'),
	('inbox_item_read', 'item_id', 'inbox_item_id', 'read.inbox_item_id'),
	('comment_thread_read', 'thread_id', 'comment_thread_id', 'read.comment_thread_id')
) AS "subject"("table_name", "old_key", "new_key", "new_name") ON "subject"."table_name" = "logged"."table_name"
CROSS JOIN LATERAL (
	SELECT jsonb_agg(DISTINCT jsonb_build_object("subject"."new_key", "each" ->> "subject"."old_key")) AS "key"
	FROM jsonb_array_elements("logged"."key") AS "each"
) AS "moved"
UNION ALL
SELECT "logged"."txid", "logged"."at", 'read.thread_root_message_id', "moved"."key", "logged"."topics"
FROM "sync_log" AS "logged"
CROSS JOIN LATERAL (
	SELECT jsonb_agg(DISTINCT jsonb_build_object('thread_root_message_id', "root"."id")) AS "key"
	FROM jsonb_array_elements("logged"."key") AS "each"
	INNER JOIN "inbox_message" AS "root" ON "root"."agent_id" = ("each" ->> 'agent_id')::uuid AND "root"."chat_id" = "each" ->> 'thread_id'
) AS "moved"
WHERE "logged"."table_name" = 'thread_read' AND "moved"."key" IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_read"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('account-inbox', CASE WHEN num_nonnulls(OLD."inbox_item_id", OLD."thread_root_message_id") > 0 THEN OLD."user_id"::text END));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
			WHERE "inbox_item"."id" = OLD."inbox_item_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('account-inbox', CASE WHEN num_nonnulls(NEW."inbox_item_id", NEW."thread_root_message_id") > 0 THEN NEW."user_id"::text END));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
			WHERE "inbox_item"."id" = NEW."inbox_item_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', OLD."agent_id", 'task_id', OLD."task_id", 'inbox_item_id', OLD."inbox_item_id", 'thread_root_message_id', OLD."thread_root_message_id", 'comment_thread_id', OLD."comment_thread_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', NEW."agent_id", 'task_id', NEW."task_id", 'inbox_item_id', NEW."inbox_item_id", 'thread_root_message_id', NEW."thread_root_message_id", 'comment_thread_id', NEW."comment_thread_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, CASE WHEN coalesce(NEW."thread_root_message_id", OLD."thread_root_message_id") IS NOT NULL THEN 'read.thread_root_message_id' WHEN coalesce(NEW."agent_id", OLD."agent_id") IS NOT NULL THEN 'read.agent_id' WHEN coalesce(NEW."task_id", OLD."task_id") IS NOT NULL THEN 'read.task_id' WHEN coalesce(NEW."inbox_item_id", OLD."inbox_item_id") IS NOT NULL THEN 'read.inbox_item_id' WHEN coalesce(NEW."comment_thread_id", OLD."comment_thread_id") IS NOT NULL THEN 'read.comment_thread_id' ELSE 'read' END,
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "read" FOR EACH ROW EXECUTE FUNCTION "app_sync_read"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "read" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."inbox_item_id" IS DISTINCT FROM NEW."inbox_item_id" OR OLD."thread_root_message_id" IS DISTINCT FROM NEW."thread_root_message_id" OR OLD."comment_thread_id" IS DISTINCT FROM NEW."comment_thread_id" OR OLD."read_through" IS DISTINCT FROM NEW."read_through" OR OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" OR OLD."done_through" IS DISTINCT FROM NEW."done_through" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_read"();
