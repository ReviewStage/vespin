-- The new key locks "agent" as well as this table, so both are taken first, letting go and backing off between
-- attempts. The key is left NOT VALID: the next folder checks it in its own transaction, once these locks are gone.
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
			LOCK TABLE "agent" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "workspace_environment_variable" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_environment_variable";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_environment_variable";
--> statement-breakpoint
ALTER TABLE "workspace_environment_variable" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "workspace_environment_variable" ADD CONSTRAINT "workspace_environment_variable_organization_agent_name" UNIQUE NULLS NOT DISTINCT("organization_id","agent_id","name");--> statement-breakpoint
CREATE INDEX "workspace_environment_variable_agent" ON "workspace_environment_variable" ("agent_id");--> statement-breakpoint
ALTER TABLE "workspace_environment_variable" ADD CONSTRAINT "workspace_environment_variable_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_workspace_environment_variable"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-environment', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-environment', NEW."organization_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "workspace_environment_variable" FOR EACH ROW EXECUTE FUNCTION "app_sync_workspace_environment_variable"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "workspace_environment_variable" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."key_version" IS DISTINCT FROM NEW."key_version" OR OLD."sealed_data_key" IS DISTINCT FROM NEW."sealed_data_key" OR OLD."sealed_value" IS DISTINCT FROM NEW."sealed_value" OR OLD."secret" IS DISTINCT FROM NEW."secret" OR OLD."created_by" IS DISTINCT FROM NEW."created_by" OR OLD."updated_by" IS DISTINCT FROM NEW."updated_by" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_workspace_environment_variable"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
