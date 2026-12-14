DROP TRIGGER IF EXISTS "app_sync_update" ON "description_comment_thread";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "description_comment_thread";
--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD COLUMN "media_id" text;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD COLUMN "media_region" jsonb;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD COLUMN "media_timestamp_ms" integer;--> statement-breakpoint
CREATE INDEX "description_comment_thread_task_media" ON "description_comment_thread" ("task_id","media_id") WHERE "media_id" is not null;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD CONSTRAINT "description_comment_thread_media" CHECK (("media_id" is null or ("page_id" is null and "anchor_from" is null and "anchor_to" is null)) and (("media_region" is null and "media_timestamp_ms" is null) or "media_id" is not null) and ("media_timestamp_ms" is null or "media_timestamp_ms" >= 0));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_description_comment_thread"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', OLD."task_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', NEW."task_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'description_comment_thread',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "description_comment_thread" FOR EACH ROW EXECUTE FUNCTION "app_sync_description_comment_thread"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "description_comment_thread" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."scope" IS DISTINCT FROM NEW."scope" OR OLD."quote" IS DISTINCT FROM NEW."quote" OR OLD."anchor_from" IS DISTINCT FROM NEW."anchor_from" OR OLD."anchor_to" IS DISTINCT FROM NEW."anchor_to" OR OLD."section" IS DISTINCT FROM NEW."section" OR OLD."page_id" IS DISTINCT FROM NEW."page_id" OR OLD."page_version" IS DISTINCT FROM NEW."page_version" OR OLD."page_element" IS DISTINCT FROM NEW."page_element" OR OLD."media_id" IS DISTINCT FROM NEW."media_id" OR OLD."media_region" IS DISTINCT FROM NEW."media_region" OR OLD."media_timestamp_ms" IS DISTINCT FROM NEW."media_timestamp_ms" OR OLD."status" IS DISTINCT FROM NEW."status" OR OLD."revision" IS DISTINCT FROM NEW."revision" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_description_comment_thread"();
