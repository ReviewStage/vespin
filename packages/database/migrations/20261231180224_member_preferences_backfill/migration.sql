-- "workspace_member_preference" moves into "member"."preferences" and is declared no longer. The release before this one
-- still reads and writes the table while this one migrates, so its writes are carried over until the next release's
-- migration drops the table (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "member", "workspace_member_preference" IN ACCESS EXCLUSIVE MODE;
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
-- The backfill below would write every membership it fills to "sync_log", so "member"'s capture comes off here and goes
-- back on after it.
DROP TRIGGER IF EXISTS "app_sync_update" ON "member";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "member";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workspace_member_preference_carry_over"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	was jsonb := jsonb_build_object(
		'agentModel', OLD."agent_model",
		'agentEffort', OLD."agent_effort",
		'agentContextWindow', OLD."agent_context_window",
		'agentPermissionMode', OLD."agent_permission_mode",
		'workingStyle', OLD."working_style",
		'voice', OLD."voice",
		'updatedAt', to_char(OLD."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	);
	now_is jsonb := jsonb_build_object(
		'agentModel', NEW."agent_model",
		'agentEffort', NEW."agent_effort",
		'agentContextWindow', NEW."agent_context_window",
		'agentPermissionMode', NEW."agent_permission_mode",
		'workingStyle', NEW."working_style",
		'voice', NEW."voice",
		'updatedAt', to_char(NEW."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	);
BEGIN
	UPDATE "member" SET "preferences" = "preferences" || (
		SELECT coalesce(jsonb_object_agg(k."key", k."value"), '{}') FROM jsonb_each(now_is) k
		WHERE k."value" IS DISTINCT FROM was -> k."key"
	)
	WHERE "organization_id" = NEW."organization_id" AND "user_id" = NEW."user_id";
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "carry_over" AFTER INSERT OR UPDATE ON "workspace_member_preference" FOR EACH ROW EXECUTE FUNCTION "workspace_member_preference_carry_over"();
--> statement-breakpoint
-- A write carried over notifies the account through "member"'s own capture.
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_member_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_member_preference";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_workspace_member_preference"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "member_copy_preferences" ON "member";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "workspace_member_preference_copy_on_join"();
--> statement-breakpoint
-- A first workspace starts from the account's own choices. They stand in "account_preference" until they move into
-- "user"."preferences", whose keys win, and that table may be dropped before or after this runs.
CREATE OR REPLACE FUNCTION "member_preferences_copy_on_join"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	home text := home_workspace_of(NEW."user_id", NEW."organization_id");
	copied jsonb;
	account jsonb;
BEGIN
	IF home IS NOT NULL THEN
		SELECT m."preferences" INTO copied FROM "member" m WHERE m."organization_id" = home AND m."user_id" = NEW."user_id";
	ELSE
		IF to_regclass('public.account_preference') IS NOT NULL THEN
			SELECT jsonb_strip_nulls(jsonb_build_object(
				'agentModel', a."agent_model",
				'agentEffort', a."agent_effort",
				'agentContextWindow', a."agent_context_window",
				'agentPermissionMode', a."agent_permission_mode",
				'workingStyle', a."working_style",
				'voice', a."voice",
				'updatedAt', to_char(a."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
			)) INTO copied FROM "account_preference" a WHERE a."user_id" = NEW."user_id";
		END IF;
		SELECT jsonb_object_agg(k."key", k."value") INTO account
		FROM "user" u CROSS JOIN LATERAL jsonb_each(u."preferences") k
		WHERE u."id" = NEW."user_id"
			AND k."key" IN ('agentModel', 'agentEffort', 'agentContextWindow', 'agentPermissionMode', 'workingStyle', 'voice', 'updatedAt');
		copied := coalesce(copied, '{}') || coalesce(account, '{}');
	END IF;
	NEW."preferences" := coalesce(copied, '{}') || NEW."preferences";
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "member_copy_preferences" BEFORE INSERT ON "member" FOR EACH ROW EXECUTE FUNCTION "member_preferences_copy_on_join"();
--> statement-breakpoint
-- Keys already in "preferences" win, so a second run changes nothing.
UPDATE "member" m SET "preferences" = jsonb_strip_nulls(jsonb_build_object(
	'agentModel', p."agent_model",
	'agentEffort', p."agent_effort",
	'agentContextWindow', p."agent_context_window",
	'agentPermissionMode', p."agent_permission_mode",
	'workingStyle', p."working_style",
	'voice', p."voice",
	'updatedAt', to_char(p."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
)) || m."preferences"
FROM "workspace_member_preference" p
WHERE p."organization_id" = m."organization_id" AND p."user_id" = m."user_id";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_member"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-people', OLD."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-automations', OLD."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-inbox', OLD."user_id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-people', NEW."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-automations', NEW."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-inbox', NEW."user_id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'member',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "member" FOR EACH ROW EXECUTE FUNCTION "app_sync_member"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "member" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."preferences" IS DISTINCT FROM NEW."preferences") EXECUTE FUNCTION "app_sync_member"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
