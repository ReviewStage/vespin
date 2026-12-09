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
			LOCK TABLE "inbox_message" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "inbox_message";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "inbox_message";
--> statement-breakpoint
CREATE TABLE "inbox_message_alias" (
	"twin_id" uuid PRIMARY KEY,
	"message_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inbox_message" ADD COLUMN "item_text" text;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_inbox_message"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
			WHERE "inbox_item"."id" = OLD."item_id"
		), '[]');
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."growing" IS DISTINCT FROM NEW."growing" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."broadcast" IS DISTINCT FROM NEW."broadcast" OR OLD."attachments" IS DISTINCT FROM NEW."attachments" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = OLD."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
			WHERE "inbox_item"."id" = NEW."item_id"
		), '[]');
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."growing" IS DISTINCT FROM NEW."growing" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."broadcast" IS DISTINCT FROM NEW."broadcast" OR OLD."attachments" IS DISTINCT FROM NEW."attachments" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = NEW."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'UPDATE' OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."growing" IS DISTINCT FROM NEW."growing" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'inbox_message',
			(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
			coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
	END IF;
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "inbox_message" FOR EACH ROW EXECUTE FUNCTION "app_sync_inbox_message"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "inbox_message" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."text" IS DISTINCT FROM NEW."text" OR OLD."item_text" IS DISTINCT FROM NEW."item_text" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."addressee_id" IS DISTINCT FROM NEW."addressee_id" OR OLD."client_key" IS DISTINCT FROM NEW."client_key" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."author_name" IS DISTINCT FROM NEW."author_name" OR OLD."attachments" IS DISTINCT FROM NEW."attachments" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."broadcast" IS DISTINCT FROM NEW."broadcast" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" OR OLD."turn_id" IS DISTINCT FROM NEW."turn_id" OR OLD."line_id" IS DISTINCT FROM NEW."line_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."growing" IS DISTINCT FROM NEW."growing") EXECUTE FUNCTION "app_sync_inbox_message"();
