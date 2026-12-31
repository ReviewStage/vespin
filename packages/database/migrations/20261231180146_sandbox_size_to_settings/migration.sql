-- "workspace_sandbox_size" moves into "organization"."settings" and is declared no longer. The release before this one still
-- reads and writes the table while this one migrates and rolls out, so a trigger copies its writes over, and the next
-- release's migration drops both (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "organization", "workspace_sandbox_size" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_sandbox_size";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_sandbox_size";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_workspace_sandbox_size"();
--> statement-breakpoint
-- backfill: each workspace's size moves to its settings beside any other key, unless the settings hold one as new, so a second run writes nothing.
UPDATE "organization" SET "settings" = "settings" || jsonb_build_object('sandboxSize', jsonb_build_object(
	'vcpus', "size"."vcpus",
	'updatedAt', to_char("size"."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
))
FROM "workspace_sandbox_size" AS "size"
WHERE "size"."organization_id" = "organization"."id"
	AND coalesce(("settings" #>> '{sandboxSize,updatedAt}')::timestamptz, '-infinity') < date_trunc('milliseconds', "size"."updated_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workspace_sandbox_size_copy"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	UPDATE "organization" SET "settings" = "settings" || jsonb_build_object('sandboxSize', jsonb_build_object(
		'vcpus', NEW."vcpus",
		'updatedAt', to_char(NEW."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	))
	WHERE "id" = NEW."organization_id";
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "workspace_sandbox_size_copy" AFTER INSERT OR UPDATE ON "workspace_sandbox_size" FOR EACH ROW EXECUTE FUNCTION "workspace_sandbox_size_copy"();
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
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."id"::text));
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "organization" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."slug" IS DISTINCT FROM NEW."slug" OR OLD."logo" IS DISTINCT FROM NEW."logo" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."metadata" IS DISTINCT FROM NEW."metadata" OR OLD."settings" IS DISTINCT FROM NEW."settings") EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
