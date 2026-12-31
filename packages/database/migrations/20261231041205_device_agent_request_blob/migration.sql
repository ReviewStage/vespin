DROP TRIGGER IF EXISTS "app_sync_update" ON "device_agent_request";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "device_agent_request";
--> statement-breakpoint
ALTER TABLE "device_agent_request" ADD COLUMN "bytes_blob_key" text;
--> statement-breakpoint
ALTER TABLE "device_agent_request" ADD COLUMN "byte_count" integer;
--> statement-breakpoint
-- An answer's key is tombstoned for later before its upload; deleting the request makes it due now.
CREATE OR REPLACE FUNCTION "device_agent_request_blob_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "attachment_blob_tombstone" ("key") VALUES (OLD."bytes_blob_key")
	ON CONFLICT ("key") DO UPDATE SET "created_at" = least("attachment_blob_tombstone"."created_at", excluded."created_at");
	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "device_agent_request_blob_tombstone" AFTER DELETE ON "device_agent_request" FOR EACH ROW
	WHEN (OLD."bytes_blob_key" IS NOT NULL)
	EXECUTE FUNCTION "device_agent_request_blob_tombstone"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_device_agent_request"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('device', OLD."device_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('device', NEW."device_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "device_agent_request" FOR EACH ROW EXECUTE FUNCTION "app_sync_device_agent_request"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "device_agent_request" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."args" IS DISTINCT FROM NEW."args" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."claimed_at" IS DISTINCT FROM NEW."claimed_at" OR OLD."settled_at" IS DISTINCT FROM NEW."settled_at") EXECUTE FUNCTION "app_sync_device_agent_request"();
