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
			LOCK TABLE "slack_agent_thread" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "slack_agent_thread";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "slack_agent_thread";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_slack_agent_thread"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_root" IS DISTINCT FROM NEW."chat_root" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."agent_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_root" IS DISTINCT FROM NEW."chat_root" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = OLD."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_root" IS DISTINCT FROM NEW."chat_root" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_root" IS DISTINCT FROM NEW."chat_root" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = NEW."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_root" IS DISTINCT FROM NEW."chat_root" THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', OLD."agent_id", 'chat_root', OLD."chat_root"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', NEW."agent_id", 'chat_root', NEW."chat_root"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'slack_agent_thread',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "slack_agent_thread" FOR EACH ROW EXECUTE FUNCTION "app_sync_slack_agent_thread"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "slack_agent_thread" FOR EACH ROW WHEN (OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."channel_id" IS DISTINCT FROM NEW."channel_id" OR OLD."thread_ts" IS DISTINCT FROM NEW."thread_ts" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."origin" IS DISTINCT FROM NEW."origin" OR OLD."chat_root" IS DISTINCT FROM NEW."chat_root" OR OLD."chat_root_at" IS DISTINCT FROM NEW."chat_root_at") EXECUTE FUNCTION "app_sync_slack_agent_thread"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
