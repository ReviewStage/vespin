DROP TRIGGER IF EXISTS "app_sync_update" ON "command";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "command";
--> statement-breakpoint
-- "command" is the one queue from here on. "device_agent_request", "sandbox_request" and "machine_command" leave the
-- schema and stay in the database with their triggers: the deployment that serves until this build is promoted still
-- queues in them, and "command_mirror" copies what it queues. A later migration drops them.
-- A tombstone may already stand for a key, due later in case its upload is never named; it falls due now.
CREATE FUNCTION "command_blob_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'UPDATE' AND NEW."blob_key" IS NOT DISTINCT FROM OLD."blob_key" THEN
		RETURN NULL;
	END IF;
	INSERT INTO "attachment_blob_tombstone" ("key") VALUES (OLD."blob_key")
	ON CONFLICT ("key") DO UPDATE SET "created_at" = least("attachment_blob_tombstone"."created_at", excluded."created_at");
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "command_blob_tombstone" AFTER DELETE OR UPDATE OF "blob_key" ON "command" FOR EACH ROW
	WHEN (OLD."blob_key" IS NOT NULL)
	EXECUTE FUNCTION "command_blob_tombstone"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_command"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('device', OLD."device_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('device', NEW."device_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'command',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "command" FOR EACH ROW EXECUTE FUNCTION "app_sync_command"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "command" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."family" IS DISTINCT FROM NEW."family" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."sandbox_name" IS DISTINCT FROM NEW."sandbox_name" OR OLD."args" IS DISTINCT FROM NEW."args" OR OLD."command" IS DISTINCT FROM NEW."command" OR OLD."timeout_seconds" IS DISTINCT FROM NEW."timeout_seconds" OR OLD."result" IS DISTINCT FROM NEW."result" OR OLD."sealed_outcome" IS DISTINCT FROM NEW."sealed_outcome" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."claimed_at" IS DISTINCT FROM NEW."claimed_at" OR OLD."settled_at" IS DISTINCT FROM NEW."settled_at") EXECUTE FUNCTION "app_sync_command"();
