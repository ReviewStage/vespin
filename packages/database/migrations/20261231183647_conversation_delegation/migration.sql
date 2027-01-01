-- "agent_delegation" is declared no longer: each row moves to its child's "conversations"."delegation". Nothing has
-- written the table since agents took over from workers, but the release before this one still reads it while this one
-- migrates, so it stands until the next release's migration drops it (apps/web/server/README.md, "Dropping a column").
-- Both tables are locked first, under a short lock_timeout, holding nothing between attempts. The backfill runs while
-- the triggers are off, so it wakes no reader.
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
			LOCK TABLE "conversations", "agent_delegation" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_delegation";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_delegation";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_agent_delegation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "conversations";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "conversations";
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "delegation" jsonb;
--> statement-breakpoint
UPDATE "conversations"
SET "delegation" = jsonb_build_object(
	'callId', "agent_delegation"."call_id",
	'model', "agent_delegation"."model",
	'effort', "agent_delegation"."effort"
)
FROM "agent_delegation"
WHERE "agent_delegation"."child_conversation_id" = "conversations"."id"
	AND "conversations"."delegation" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_conversations"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('conversation', OLD."id"::text), jsonb_build_array('conversation', OLD."parent_conversation_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('agent', "agent"."id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."conversation_id" = OLD."id"
			), '[]');
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "agent"."task_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."conversation_id" = OLD."id"
			), '[]');
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."conversation_id" = OLD."id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('conversation', NEW."id"::text), jsonb_build_array('conversation', NEW."parent_conversation_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('agent', "agent"."id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."conversation_id" = NEW."id"
			), '[]');
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "agent"."task_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."conversation_id" = NEW."id"
			), '[]');
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."conversation_id" = NEW."id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'UPDATE' OR OLD."runtime_session_id" IS DISTINCT FROM NEW."runtime_session_id" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'conversations',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "conversations" FOR EACH ROW EXECUTE FUNCTION "app_sync_conversations"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "conversations" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."parent_conversation_id" IS DISTINCT FROM NEW."parent_conversation_id" OR OLD."runtime_session_id" IS DISTINCT FROM NEW."runtime_session_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."label" IS DISTINCT FROM NEW."label" OR OLD."runtime" IS DISTINCT FROM NEW."runtime" OR OLD."rewound_revision" IS DISTINCT FROM NEW."rewound_revision" OR OLD."native_rewind" IS DISTINCT FROM NEW."native_rewind" OR OLD."native_handed" IS DISTINCT FROM NEW."native_handed" OR OLD."delegation" IS DISTINCT FROM NEW."delegation") EXECUTE FUNCTION "app_sync_conversations"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
