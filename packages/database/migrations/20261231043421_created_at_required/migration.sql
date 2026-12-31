DROP TRIGGER IF EXISTS "app_sync_update" ON "description_revision";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "description_revision";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_page_version";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_page_version";
--> statement-breakpoint
-- The validated checks let SET NOT NULL skip its scan.
ALTER TABLE "description_revision" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "description_revision" DROP CONSTRAINT "description_revision_created_at_set";--> statement-breakpoint
ALTER TABLE "task_page_version" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "task_page_version" DROP CONSTRAINT "task_page_version_created_at_set";--> statement-breakpoint
ALTER TABLE "sync_log" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_log" DROP CONSTRAINT "sync_log_created_at_set";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_description_revision"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('task_id', OLD."task_id", 'seq', OLD."seq"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('task_id', NEW."task_id", 'seq', NEW."seq"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'description_revision',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "description_revision" FOR EACH ROW EXECUTE FUNCTION "app_sync_description_revision"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "description_revision" FOR EACH ROW WHEN (OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."actor" IS DISTINCT FROM NEW."actor" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."via_client_id" IS DISTINCT FROM NEW."via_client_id" OR OLD."changes" IS DISTINCT FROM NEW."changes" OR OLD."started_at" IS DISTINCT FROM NEW."started_at" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."restored_from" IS DISTINCT FROM NEW."restored_from") EXECUTE FUNCTION "app_sync_description_revision"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_task_page_version"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', OLD."task_id"::text), jsonb_build_array('agent', OLD."agent_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', NEW."task_id"::text), jsonb_build_array('agent', NEW."agent_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'task_page_version',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "task_page_version" FOR EACH ROW EXECUTE FUNCTION "app_sync_task_page_version"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "task_page_version" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."workspace_id" IS DISTINCT FROM NEW."workspace_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."page_id" IS DISTINCT FROM NEW."page_id" OR OLD."version" IS DISTINCT FROM NEW."version" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."html" IS DISTINCT FROM NEW."html" OR OLD."shown_by" IS DISTINCT FROM NEW."shown_by" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_task_page_version"();
