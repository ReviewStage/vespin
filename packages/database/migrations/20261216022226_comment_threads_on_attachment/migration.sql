-- A media comment thread is homed on its picture rather than only on a task: `attachment_id` names the picture,
-- backfilled where `media_id` names a commentable attachment of the thread's workspace, and `task_id` becomes
-- nullable, so a thread on a picture no task holds needs only the picture; a check keeps every thread on one or the
-- other, and a picture's delete deletes its threads. `workspace_id` lands on threads and comments, backfilled from
-- each row's task, and takes over the comment client key's uniqueness from the task. It stays nullable here, so a
-- service still running the code before it writes on; a later migration backfills what that wrote and makes it NOT
-- NULL. The new foreign keys take SHARE ROW EXCLUSIVE on "organization" and "attachment", the backfill reads "task",
-- the columns and indexes take the comment tables' own locks, and the comment-file check takes the attachment
-- table's, so all are taken first, in the order a task's delete cascades through threads, their comments, and the
-- comments' files, as 20261203232837_workspace_pages takes its locks: under a short lock_timeout of their own,
-- letting them go and backing off holding none between attempts.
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
			LOCK TABLE "organization", "task" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "description_comment_thread", "description_comment", "attachment" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "description_comment_thread";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "description_comment_thread";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "description_comment";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "description_comment";
--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD COLUMN "attachment_id" uuid;--> statement-breakpoint
ALTER TABLE "description_comment" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ALTER COLUMN "task_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "description_comment" ALTER COLUMN "task_id" DROP NOT NULL;--> statement-breakpoint
UPDATE "description_comment_thread" SET "workspace_id" = "task"."organization_id"
FROM "task"
WHERE "task"."id" = "description_comment_thread"."task_id";--> statement-breakpoint
UPDATE "description_comment" SET "workspace_id" = "task"."organization_id"
FROM "task"
WHERE "task"."id" = "description_comment"."task_id";--> statement-breakpoint
UPDATE "description_comment_thread" SET "attachment_id" = "picture"."id"
FROM "attachment" AS "picture"
LEFT JOIN "task" AS "picture_task" ON "picture_task"."id" = "picture"."task_id"
LEFT JOIN "agent" AS "picture_agent" ON "picture_agent"."conversation_id" = "picture"."conversation_id"
LEFT JOIN "inbox_item" AS "picture_item" ON "picture_item"."id" = "picture"."inbox_item_id"
WHERE "picture"."id" = CASE
	WHEN "description_comment_thread"."media_id" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
	THEN "description_comment_thread"."media_id"::uuid
END
AND "picture"."description_comment_id" IS NULL
AND "picture"."composer_draft_id" IS NULL
AND "description_comment_thread"."workspace_id" = CASE
	WHEN "picture"."conversation_id" IS NOT NULL THEN "picture_agent"."organization_id"
	WHEN "picture"."inbox_item_id" IS NOT NULL THEN "picture_item"."organization_id"
	ELSE "picture_task"."organization_id"
END;--> statement-breakpoint
DROP INDEX "description_comment_client_key";--> statement-breakpoint
CREATE UNIQUE INDEX "description_comment_client_key" ON "description_comment" ("workspace_id","client_key") WHERE "client_key" is not null;--> statement-breakpoint
CREATE INDEX "description_comment_workspace" ON "description_comment" ("workspace_id");--> statement-breakpoint
CREATE INDEX "description_comment_thread_attachment" ON "description_comment_thread" ("attachment_id","created_at") WHERE "attachment_id" is not null;--> statement-breakpoint
CREATE INDEX "description_comment_thread_workspace" ON "description_comment_thread" ("workspace_id");--> statement-breakpoint
ALTER TABLE "description_comment" ADD CONSTRAINT "description_comment_workspace_id_organization_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD CONSTRAINT "description_comment_thread_workspace_id_organization_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD CONSTRAINT "description_comment_thread_attachment_id_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachment"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD CONSTRAINT "description_comment_thread_home" CHECK ("task_id" is not null or "attachment_id" is not null);--> statement-breakpoint
ALTER TABLE "attachment" DROP CONSTRAINT "attachment_description_comment_file", ADD CONSTRAINT "attachment_description_comment_file" CHECK ("description_comment_id" is null or ("organization_id" is not null and "name" is not null and "position" is not null and "byte_count" <= 3000000));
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "description_comment_thread" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."workspace_id" IS DISTINCT FROM NEW."workspace_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."attachment_id" IS DISTINCT FROM NEW."attachment_id" OR OLD."scope" IS DISTINCT FROM NEW."scope" OR OLD."quote" IS DISTINCT FROM NEW."quote" OR OLD."anchor_from" IS DISTINCT FROM NEW."anchor_from" OR OLD."anchor_to" IS DISTINCT FROM NEW."anchor_to" OR OLD."section" IS DISTINCT FROM NEW."section" OR OLD."page_id" IS DISTINCT FROM NEW."page_id" OR OLD."page_version" IS DISTINCT FROM NEW."page_version" OR OLD."page_element" IS DISTINCT FROM NEW."page_element" OR OLD."media_id" IS DISTINCT FROM NEW."media_id" OR OLD."media_region" IS DISTINCT FROM NEW."media_region" OR OLD."media_timestamp_ms" IS DISTINCT FROM NEW."media_timestamp_ms" OR OLD."status" IS DISTINCT FROM NEW."status" OR OLD."revision" IS DISTINCT FROM NEW."revision" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_description_comment_thread"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_description_comment"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
		pg_current_xact_id()::text::bigint, 'description_comment',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "description_comment" FOR EACH ROW EXECUTE FUNCTION "app_sync_description_comment"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "description_comment" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."thread_id" IS DISTINCT FROM NEW."thread_id" OR OLD."workspace_id" IS DISTINCT FROM NEW."workspace_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."actor" IS DISTINCT FROM NEW."actor" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."words" IS DISTINCT FROM NEW."words" OR OLD."asked_actor" IS DISTINCT FROM NEW."asked_actor" OR OLD."asked_agent_id" IS DISTINCT FROM NEW."asked_agent_id" OR OLD."client_key" IS DISTINCT FROM NEW."client_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at") EXECUTE FUNCTION "app_sync_description_comment"();
