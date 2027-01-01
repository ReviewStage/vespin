-- "task_number_counter" becomes "organization"."last_task_number". Nothing declares the table from this release on, but the
-- release before it still numbers tasks from it while this one migrates and rolls out, so a trigger takes those numbers from
-- "organization" too: one row numbers a workspace's tasks, whichever release makes them. The next release's migration drops
-- the trigger and the table (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "organization", "task_number_counter" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "organization";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "organization";
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "last_task_number" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "organization" SET "last_task_number" = greatest("organization"."last_task_number", "task_number_counter"."last_number")
FROM "task_number_counter"
WHERE "task_number_counter"."organization_id" = "organization"."id";
--> statement-breakpoint
-- The release before this one upserts its workspace's counter. An insert that meets a counter fires this for the insert, then
-- for the update it becomes, so the insert only locks the workspace, before the counter every time, and the update takes the number.
CREATE OR REPLACE FUNCTION "task_number_counter_from_organization"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		PERFORM 1 FROM "organization" WHERE "id" = NEW."organization_id" FOR NO KEY UPDATE;
		IF EXISTS (SELECT 1 FROM "task_number_counter" WHERE "organization_id" = NEW."organization_id") THEN
			RETURN NEW;
		END IF;
	END IF;
	UPDATE "organization" SET "last_task_number" = "last_task_number" + 1
	WHERE "id" = NEW."organization_id"
	RETURNING "last_task_number" INTO NEW."last_number";
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "task_number_counter_from_organization" BEFORE INSERT OR UPDATE ON "task_number_counter" FOR EACH ROW EXECUTE FUNCTION "task_number_counter_from_organization"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_organization"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."id"::text), jsonb_build_array('account', OLD."personal_user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."id"::text), jsonb_build_array('account', NEW."personal_user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'organization',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "organization" FOR EACH ROW EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "organization" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."slug" IS DISTINCT FROM NEW."slug" OR OLD."logo" IS DISTINCT FROM NEW."logo" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."metadata" IS DISTINCT FROM NEW."metadata" OR OLD."settings" IS DISTINCT FROM NEW."settings" OR OLD."personal_user_id" IS DISTINCT FROM NEW."personal_user_id") EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
