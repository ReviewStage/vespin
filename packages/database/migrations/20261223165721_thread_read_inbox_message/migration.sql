-- A thread's read mark names its root message by `inbox_message_id`, so the mark is deleted with it; `thread_id` names
-- the same message by its `chat_id`, which nothing enforces. The column is nullable and `thread_id` stays the key here,
-- so a service still running the code before it writes on; a later migration backfills what that wrote and requires it.
-- The index and the foreign key read a table of about 3,300 rows, the column null in each. The foreign key takes
-- SHARE ROW EXCLUSIVE on "inbox_message", so it is taken first, then the mark's table, in the order a delete cascades,
-- under a short lock_timeout, letting them go and backing off holding none between attempts.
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
			LOCK TABLE "inbox_message" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "thread_read" IN ACCESS EXCLUSIVE MODE;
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
-- With the locks held, no statement below waits on another; one that does gives up rather than
-- queueing live traffic behind it.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "thread_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "thread_read";
--> statement-breakpoint
ALTER TABLE "thread_read" ADD COLUMN "inbox_message_id" uuid;--> statement-breakpoint
CREATE INDEX "thread_read_inbox_message" ON "thread_read" ("inbox_message_id");--> statement-breakpoint
ALTER TABLE "thread_read" ADD CONSTRAINT "thread_read_inbox_message_id_inbox_message_id_fkey" FOREIGN KEY ("inbox_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_thread_read"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', OLD."user_id", 'agent_id', OLD."agent_id", 'thread_kind', OLD."thread_kind", 'thread_id', OLD."thread_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', NEW."user_id", 'agent_id', NEW."agent_id", 'thread_kind', NEW."thread_kind", 'thread_id', NEW."thread_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'thread_read',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "thread_read" FOR EACH ROW EXECUTE FUNCTION "app_sync_thread_read"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "thread_read" FOR EACH ROW WHEN (OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."thread_kind" IS DISTINCT FROM NEW."thread_kind" OR OLD."thread_id" IS DISTINCT FROM NEW."thread_id" OR OLD."inbox_message_id" IS DISTINCT FROM NEW."inbox_message_id" OR OLD."read_through" IS DISTINCT FROM NEW."read_through" OR OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" OR OLD."remind_at" IS DISTINCT FROM NEW."remind_at" OR OLD."remind_through" IS DISTINCT FROM NEW."remind_through" OR OLD."remind_message_id" IS DISTINCT FROM NEW."remind_message_id" OR OLD."done_through" IS DISTINCT FROM NEW."done_through") EXECUTE FUNCTION "app_sync_thread_read"();
