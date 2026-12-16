DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_sandbox";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_sandbox";
--> statement-breakpoint
ALTER TABLE "agent_sandbox" ADD COLUMN "release_attempted_at" timestamp with time zone;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_agent_sandbox"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "agent"."task_id"::text)), (jsonb_build_array('workspace', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = OLD."agent_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "agent"."task_id"::text)), (jsonb_build_array('workspace', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = NEW."agent_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('sandbox_name', OLD."sandbox_name"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('sandbox_name', NEW."sandbox_name"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'agent_sandbox',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "agent_sandbox" FOR EACH ROW EXECUTE FUNCTION "app_sync_agent_sandbox"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "agent_sandbox" FOR EACH ROW WHEN (OLD."sandbox_name" IS DISTINCT FROM NEW."sandbox_name" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."used_at" IS DISTINCT FROM NEW."used_at" OR OLD."state" IS DISTINCT FROM NEW."state" OR OLD."booting_since" IS DISTINCT FROM NEW."booting_since") EXECUTE FUNCTION "app_sync_agent_sandbox"();
--> statement-breakpoint
UPDATE "host_sandbox" SET "device_id" = "live"."id" FROM "device" AS "old", "device" AS "live", "agent" WHERE "host_sandbox"."device_id" = "old"."id" AND "old"."removed_at" IS NOT NULL AND "old"."machine_id" IS NOT NULL AND "live"."user_id" = "old"."user_id" AND "live"."machine_id" = "old"."machine_id" AND "live"."platform" = "old"."platform" AND "live"."removed_at" IS NULL AND "live"."id" <> "old"."id" AND "agent"."id"::text = "host_sandbox"."tags"->>'agentId' AND "agent"."device_id" = "live"."id" AND "host_sandbox"."desired_state" <> 'deleted';
--> statement-breakpoint
UPDATE "host_sandbox" SET "desired_state" = 'deleted' FROM "device" WHERE "host_sandbox"."device_id" = "device"."id" AND "device"."removed_at" IS NOT NULL AND "host_sandbox"."desired_state" <> 'deleted';
