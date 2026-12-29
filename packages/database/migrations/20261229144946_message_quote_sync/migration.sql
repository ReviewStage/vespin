DROP TRIGGER IF EXISTS "app_sync_update" ON "message_quote";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "message_quote";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_message_quote"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."holder_agent_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."holder_agent_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('holder_agent_id', OLD."holder_agent_id", 'holder_message_id', OLD."holder_message_id", 'agent_id', OLD."agent_id", 'message_id', OLD."message_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('holder_agent_id', NEW."holder_agent_id", 'holder_message_id', NEW."holder_message_id", 'agent_id', NEW."agent_id", 'message_id', NEW."message_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'message_quote',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "message_quote" FOR EACH ROW EXECUTE FUNCTION "app_sync_message_quote"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "message_quote" FOR EACH ROW WHEN (OLD."holder_agent_id" IS DISTINCT FROM NEW."holder_agent_id" OR OLD."holder_message_id" IS DISTINCT FROM NEW."holder_message_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."preview" IS DISTINCT FROM NEW."preview" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_message_quote"();
