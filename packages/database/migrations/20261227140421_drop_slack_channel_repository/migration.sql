SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	IF to_regclass('slack_channel_repository') IS NULL THEN
		RETURN;
	END IF;
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "slack_channel_repository" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "slack_installation" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "slack_installation";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "slack_installation";
--> statement-breakpoint
DROP TABLE IF EXISTS "slack_channel_repository";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_slack_channel_repository"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_slack_installation"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-integrations', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-integrations', NEW."organization_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "slack_installation" FOR EACH ROW EXECUTE FUNCTION "app_sync_slack_installation"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "slack_installation" FOR EACH ROW WHEN (OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."team_id" IS DISTINCT FROM NEW."team_id" OR OLD."team_name" IS DISTINCT FROM NEW."team_name" OR OLD."team_url" IS DISTINCT FROM NEW."team_url" OR OLD."linked_by_user_id" IS DISTINCT FROM NEW."linked_by_user_id" OR OLD."bot_key_version" IS DISTINCT FROM NEW."bot_key_version" OR OLD."bot_sealed_data_key" IS DISTINCT FROM NEW."bot_sealed_data_key" OR OLD."bot_sealed_token" IS DISTINCT FROM NEW."bot_sealed_token" OR OLD."bot_user_id" IS DISTINCT FROM NEW."bot_user_id" OR OLD."bot_scopes" IS DISTINCT FROM NEW."bot_scopes" OR OLD."bot_id" IS DISTINCT FROM NEW."bot_id" OR OLD."app_id" IS DISTINCT FROM NEW."app_id" OR OLD."enterprise_id" IS DISTINCT FROM NEW."enterprise_id" OR OLD."is_enterprise_install" IS DISTINCT FROM NEW."is_enterprise_install" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_slack_installation"();
