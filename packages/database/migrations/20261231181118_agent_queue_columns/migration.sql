-- "agent_queue"'s three columns move onto "agent". This release declares and reads "agent_queue" nowhere; the next one's
-- migration drops it (apps/web/server/README.md, "Dropping a column"). Both tables are locked first, under a short
-- lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "agent", "agent_queue" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_queue";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_queue";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_agent_queue"();
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "queue_revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "queue_paused_because" text;
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "queue_paused_refusal" text;
--> statement-breakpoint
-- A row already at its queue's revision is left alone, so a second run writes nothing.
UPDATE "agent"
SET "queue_revision" = "agent_queue"."revision",
	"queue_paused_because" = "agent_queue"."paused_because",
	"queue_paused_refusal" = "agent_queue"."paused_refusal"
FROM "agent_queue"
WHERE "agent"."id" = "agent_queue"."agent_id"
	AND "agent"."queue_revision" < "agent_queue"."revision";
--> statement-breakpoint
-- The release before this one reads and writes "agent_queue" until its last request ends, so a write to either side
-- moves the other. Both releases write under the same advisory lock per agent, and a copy that changes nothing stops
-- there. The migration that drops "agent_queue" drops these.
CREATE OR REPLACE FUNCTION "agent_queue_mirror_to_agent"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	UPDATE "agent"
	SET "queue_revision" = NEW."revision",
		"queue_paused_because" = NEW."paused_because",
		"queue_paused_refusal" = NEW."paused_refusal"
	WHERE "id" = NEW."agent_id"
		AND ("queue_revision", "queue_paused_because", "queue_paused_refusal")
			IS DISTINCT FROM (NEW."revision", NEW."paused_because", NEW."paused_refusal");
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "agent_queue_mirror" AFTER INSERT OR UPDATE ON "agent_queue" FOR EACH ROW EXECUTE FUNCTION "agent_queue_mirror_to_agent"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "agent_queue_mirror_from_agent"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "agent_queue" AS "standing" ("agent_id", "revision", "paused_because", "paused_refusal")
	VALUES (NEW."id", NEW."queue_revision", NEW."queue_paused_because", NEW."queue_paused_refusal")
	ON CONFLICT ("agent_id") DO UPDATE
	SET "revision" = excluded."revision",
		"paused_because" = excluded."paused_because",
		"paused_refusal" = excluded."paused_refusal"
	WHERE ("standing"."revision", "standing"."paused_because", "standing"."paused_refusal")
		IS DISTINCT FROM (excluded."revision", excluded."paused_because", excluded."paused_refusal");
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "agent_queue_mirror" AFTER UPDATE OF "queue_revision", "queue_paused_because", "queue_paused_refusal" ON "agent" FOR EACH ROW WHEN ((OLD."queue_revision", OLD."queue_paused_because", OLD."queue_paused_refusal") IS DISTINCT FROM (NEW."queue_revision", NEW."queue_paused_because", NEW."queue_paused_refusal")) EXECUTE FUNCTION "agent_queue_mirror_from_agent"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_agent"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."id"::text));
		IF TG_OP = 'DELETE' OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."personal_name" IS DISTINCT FROM NEW."personal_name" OR OLD."face" IS DISTINCT FROM NEW."face" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-manager-chats', OLD."organization_id"::text));
		END IF;
		IF TG_OP = 'DELETE' OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('reach', OLD."id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."automation_id" IS DISTINCT FROM NEW."automation_id" OR OLD."automation_run_id" IS DISTINCT FROM NEW."automation_run_id" OR OLD."automation_origin" IS DISTINCT FROM NEW."automation_origin" OR OLD."started_from" IS DISTINCT FROM NEW."started_from" OR OLD."source" IS DISTINCT FROM NEW."source" OR OLD."started_by_agent_id" IS DISTINCT FROM NEW."started_by_agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."model" IS DISTINCT FROM NEW."model" OR OLD."effort" IS DISTINCT FROM NEW."effort" OR OLD."context_window" IS DISTINCT FROM NEW."context_window" OR OLD."description_snapshot" IS DISTINCT FROM NEW."description_snapshot" OR OLD."prompt" IS DISTINCT FROM NEW."prompt" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."branch" IS DISTINCT FROM NEW."branch" OR OLD."start_branch" IS DISTINCT FROM NEW."start_branch" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."personal_name" IS DISTINCT FROM NEW."personal_name" OR OLD."compacted_at" IS DISTINCT FROM NEW."compacted_at" OR OLD."said_at" IS DISTINCT FROM NEW."said_at" OR OLD."notice" IS DISTINCT FROM NEW."notice" OR OLD."face" IS DISTINCT FROM NEW."face" OR OLD."background" IS DISTINCT FROM NEW."background" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" OR OLD."archived_at" IS DISTINCT FROM NEW."archived_at" OR OLD."archived_by" IS DISTINCT FROM NEW."archived_by" OR OLD."disabled_servers" IS DISTINCT FROM NEW."disabled_servers" OR OLD."mentioned_servers" IS DISTINCT FROM NEW."mentioned_servers" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."payer" IS DISTINCT FROM NEW."payer" OR OLD."credential_source" IS DISTINCT FROM NEW."credential_source" OR OLD."subscription_id" IS DISTINCT FROM NEW."subscription_id" OR OLD."runner_token_hash" IS DISTINCT FROM NEW."runner_token_hash" OR OLD."runner_launch" IS DISTINCT FROM NEW."runner_launch" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."machine" IS DISTINCT FROM NEW."machine" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."target_device_id" IS DISTINCT FROM NEW."target_device_id" OR OLD."permission_mode" IS DISTINCT FROM NEW."permission_mode" OR OLD."idempotency_key" IS DISTINCT FROM NEW."idempotency_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."from_message" IS DISTINCT FROM NEW."from_message" OR OLD."boot_state" IS DISTINCT FROM NEW."boot_state" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', OLD."task_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."automation_id" IS DISTINCT FROM NEW."automation_id" OR OLD."automation_run_id" IS DISTINCT FROM NEW."automation_run_id" OR OLD."automation_origin" IS DISTINCT FROM NEW."automation_origin" OR OLD."started_from" IS DISTINCT FROM NEW."started_from" OR OLD."source" IS DISTINCT FROM NEW."source" OR OLD."started_by_agent_id" IS DISTINCT FROM NEW."started_by_agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."model" IS DISTINCT FROM NEW."model" OR OLD."effort" IS DISTINCT FROM NEW."effort" OR OLD."context_window" IS DISTINCT FROM NEW."context_window" OR OLD."description_snapshot" IS DISTINCT FROM NEW."description_snapshot" OR OLD."prompt" IS DISTINCT FROM NEW."prompt" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."branch" IS DISTINCT FROM NEW."branch" OR OLD."start_branch" IS DISTINCT FROM NEW."start_branch" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."personal_name" IS DISTINCT FROM NEW."personal_name" OR OLD."compacted_at" IS DISTINCT FROM NEW."compacted_at" OR OLD."said_at" IS DISTINCT FROM NEW."said_at" OR OLD."notice" IS DISTINCT FROM NEW."notice" OR OLD."face" IS DISTINCT FROM NEW."face" OR OLD."background" IS DISTINCT FROM NEW."background" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" OR OLD."archived_at" IS DISTINCT FROM NEW."archived_at" OR OLD."archived_by" IS DISTINCT FROM NEW."archived_by" OR OLD."disabled_servers" IS DISTINCT FROM NEW."disabled_servers" OR OLD."mentioned_servers" IS DISTINCT FROM NEW."mentioned_servers" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."payer" IS DISTINCT FROM NEW."payer" OR OLD."credential_source" IS DISTINCT FROM NEW."credential_source" OR OLD."subscription_id" IS DISTINCT FROM NEW."subscription_id" OR OLD."runner_token_hash" IS DISTINCT FROM NEW."runner_token_hash" OR OLD."runner_launch" IS DISTINCT FROM NEW."runner_launch" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."machine" IS DISTINCT FROM NEW."machine" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."target_device_id" IS DISTINCT FROM NEW."target_device_id" OR OLD."permission_mode" IS DISTINCT FROM NEW."permission_mode" OR OLD."idempotency_key" IS DISTINCT FROM NEW."idempotency_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."from_message" IS DISTINCT FROM NEW."from_message" OR OLD."boot_state" IS DISTINCT FROM NEW."boot_state" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."automation_id" IS DISTINCT FROM NEW."automation_id" OR OLD."automation_run_id" IS DISTINCT FROM NEW."automation_run_id" OR OLD."automation_origin" IS DISTINCT FROM NEW."automation_origin" OR OLD."started_from" IS DISTINCT FROM NEW."started_from" OR OLD."source" IS DISTINCT FROM NEW."source" OR OLD."started_by_agent_id" IS DISTINCT FROM NEW."started_by_agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."model" IS DISTINCT FROM NEW."model" OR OLD."effort" IS DISTINCT FROM NEW."effort" OR OLD."context_window" IS DISTINCT FROM NEW."context_window" OR OLD."description_snapshot" IS DISTINCT FROM NEW."description_snapshot" OR OLD."prompt" IS DISTINCT FROM NEW."prompt" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."branch" IS DISTINCT FROM NEW."branch" OR OLD."start_branch" IS DISTINCT FROM NEW."start_branch" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."personal_name" IS DISTINCT FROM NEW."personal_name" OR OLD."compacted_at" IS DISTINCT FROM NEW."compacted_at" OR OLD."said_at" IS DISTINCT FROM NEW."said_at" OR OLD."notice" IS DISTINCT FROM NEW."notice" OR OLD."face" IS DISTINCT FROM NEW."face" OR OLD."background" IS DISTINCT FROM NEW."background" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" OR OLD."archived_at" IS DISTINCT FROM NEW."archived_at" OR OLD."archived_by" IS DISTINCT FROM NEW."archived_by" OR OLD."disabled_servers" IS DISTINCT FROM NEW."disabled_servers" OR OLD."mentioned_servers" IS DISTINCT FROM NEW."mentioned_servers" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."payer" IS DISTINCT FROM NEW."payer" OR OLD."credential_source" IS DISTINCT FROM NEW."credential_source" OR OLD."subscription_id" IS DISTINCT FROM NEW."subscription_id" OR OLD."runner_token_hash" IS DISTINCT FROM NEW."runner_token_hash" OR OLD."runner_launch" IS DISTINCT FROM NEW."runner_launch" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."machine" IS DISTINCT FROM NEW."machine" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."target_device_id" IS DISTINCT FROM NEW."target_device_id" OR OLD."permission_mode" IS DISTINCT FROM NEW."permission_mode" OR OLD."idempotency_key" IS DISTINCT FROM NEW."idempotency_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."from_message" IS DISTINCT FROM NEW."from_message" OR OLD."boot_state" IS DISTINCT FROM NEW."boot_state" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', NEW."task_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."automation_id" IS DISTINCT FROM NEW."automation_id" OR OLD."automation_run_id" IS DISTINCT FROM NEW."automation_run_id" OR OLD."automation_origin" IS DISTINCT FROM NEW."automation_origin" OR OLD."started_from" IS DISTINCT FROM NEW."started_from" OR OLD."source" IS DISTINCT FROM NEW."source" OR OLD."started_by_agent_id" IS DISTINCT FROM NEW."started_by_agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."model" IS DISTINCT FROM NEW."model" OR OLD."effort" IS DISTINCT FROM NEW."effort" OR OLD."context_window" IS DISTINCT FROM NEW."context_window" OR OLD."description_snapshot" IS DISTINCT FROM NEW."description_snapshot" OR OLD."prompt" IS DISTINCT FROM NEW."prompt" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."branch" IS DISTINCT FROM NEW."branch" OR OLD."start_branch" IS DISTINCT FROM NEW."start_branch" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."personal_name" IS DISTINCT FROM NEW."personal_name" OR OLD."compacted_at" IS DISTINCT FROM NEW."compacted_at" OR OLD."said_at" IS DISTINCT FROM NEW."said_at" OR OLD."notice" IS DISTINCT FROM NEW."notice" OR OLD."face" IS DISTINCT FROM NEW."face" OR OLD."background" IS DISTINCT FROM NEW."background" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" OR OLD."archived_at" IS DISTINCT FROM NEW."archived_at" OR OLD."archived_by" IS DISTINCT FROM NEW."archived_by" OR OLD."disabled_servers" IS DISTINCT FROM NEW."disabled_servers" OR OLD."mentioned_servers" IS DISTINCT FROM NEW."mentioned_servers" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."payer" IS DISTINCT FROM NEW."payer" OR OLD."credential_source" IS DISTINCT FROM NEW."credential_source" OR OLD."subscription_id" IS DISTINCT FROM NEW."subscription_id" OR OLD."runner_token_hash" IS DISTINCT FROM NEW."runner_token_hash" OR OLD."runner_launch" IS DISTINCT FROM NEW."runner_launch" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."machine" IS DISTINCT FROM NEW."machine" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."target_device_id" IS DISTINCT FROM NEW."target_device_id" OR OLD."permission_mode" IS DISTINCT FROM NEW."permission_mode" OR OLD."idempotency_key" IS DISTINCT FROM NEW."idempotency_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."from_message" IS DISTINCT FROM NEW."from_message" OR OLD."boot_state" IS DISTINCT FROM NEW."boot_state" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'agent',
		(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
		coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
	FOR sync_topic IN
		SELECT DISTINCT "value" FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL AND "value" ->> 0 <> 'reach' ORDER BY "value"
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "agent" FOR EACH ROW EXECUTE FUNCTION "app_sync_agent"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "agent" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."automation_id" IS DISTINCT FROM NEW."automation_id" OR OLD."automation_run_id" IS DISTINCT FROM NEW."automation_run_id" OR OLD."automation_origin" IS DISTINCT FROM NEW."automation_origin" OR OLD."started_from" IS DISTINCT FROM NEW."started_from" OR OLD."source" IS DISTINCT FROM NEW."source" OR OLD."started_by_agent_id" IS DISTINCT FROM NEW."started_by_agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."model" IS DISTINCT FROM NEW."model" OR OLD."effort" IS DISTINCT FROM NEW."effort" OR OLD."context_window" IS DISTINCT FROM NEW."context_window" OR OLD."description_snapshot" IS DISTINCT FROM NEW."description_snapshot" OR OLD."prompt" IS DISTINCT FROM NEW."prompt" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."branch" IS DISTINCT FROM NEW."branch" OR OLD."start_branch" IS DISTINCT FROM NEW."start_branch" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."personal_name" IS DISTINCT FROM NEW."personal_name" OR OLD."compacted_at" IS DISTINCT FROM NEW."compacted_at" OR OLD."said_at" IS DISTINCT FROM NEW."said_at" OR OLD."notice" IS DISTINCT FROM NEW."notice" OR OLD."face" IS DISTINCT FROM NEW."face" OR OLD."background" IS DISTINCT FROM NEW."background" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" OR OLD."archived_at" IS DISTINCT FROM NEW."archived_at" OR OLD."archived_by" IS DISTINCT FROM NEW."archived_by" OR OLD."disabled_servers" IS DISTINCT FROM NEW."disabled_servers" OR OLD."mentioned_servers" IS DISTINCT FROM NEW."mentioned_servers" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."payer" IS DISTINCT FROM NEW."payer" OR OLD."credential_source" IS DISTINCT FROM NEW."credential_source" OR OLD."subscription_id" IS DISTINCT FROM NEW."subscription_id" OR OLD."runner_token_hash" IS DISTINCT FROM NEW."runner_token_hash" OR OLD."runner_launch" IS DISTINCT FROM NEW."runner_launch" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."machine" IS DISTINCT FROM NEW."machine" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."target_device_id" IS DISTINCT FROM NEW."target_device_id" OR OLD."permission_mode" IS DISTINCT FROM NEW."permission_mode" OR OLD."idempotency_key" IS DISTINCT FROM NEW."idempotency_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."from_message" IS DISTINCT FROM NEW."from_message" OR OLD."boot_state" IS DISTINCT FROM NEW."boot_state" OR OLD."queue_revision" IS DISTINCT FROM NEW."queue_revision" OR OLD."queue_paused_because" IS DISTINCT FROM NEW."queue_paused_because" OR OLD."queue_paused_refusal" IS DISTINCT FROM NEW."queue_paused_refusal") EXECUTE FUNCTION "app_sync_agent"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
