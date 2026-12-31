DROP TRIGGER IF EXISTS "app_sync_update" ON "automation";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "automation";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "device_agent_line";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "device_agent_line";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "github_personal_token";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "github_personal_token";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "sandbox_request";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "sandbox_request";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "slack_installation";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "slack_installation";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_environment_variable";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_environment_variable";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_automation"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text), jsonb_build_array('workspace-automations', OLD."organization_id"::text), jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('account-inbox', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text), jsonb_build_array('workspace-automations', NEW."organization_id"::text), jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('account-inbox', NEW."user_id"::text));
	END IF;
	IF TG_OP <> 'UPDATE' THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'automation',
			(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
			coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "automation" FOR EACH ROW EXECUTE FUNCTION "app_sync_automation"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "automation" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."scope" IS DISTINCT FROM NEW."scope" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."enabled" IS DISTINCT FROM NEW."enabled" OR OLD."paused_for" IS DISTINCT FROM NEW."paused_for" OR OLD."trigger_kind" IS DISTINCT FROM NEW."trigger_kind" OR OLD."trigger" IS DISTINCT FROM NEW."trigger" OR OLD."action" IS DISTINCT FROM NEW."action" OR OLD."guards" IS DISTINCT FROM NEW."guards" OR OLD."next_run_at" IS DISTINCT FROM NEW."next_run_at" OR OLD."repositories" IS DISTINCT FROM NEW."repositories" OR OLD."target_kind" IS DISTINCT FROM NEW."target_kind" OR OLD."target_agent_id" IS DISTINCT FROM NEW."target_agent_id" OR OLD."private_manager_id" IS DISTINCT FROM NEW."private_manager_id" OR OLD."archive_successful" IS DISTINCT FROM NEW."archive_successful" OR OLD."preset" IS DISTINCT FROM NEW."preset" OR OLD."runs_on_machine" IS DISTINCT FROM NEW."runs_on_machine" OR OLD."runs_on_device_id" IS DISTINCT FROM NEW."runs_on_device_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_automation"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_device_agent_line"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('device', OLD."device_id"::text), jsonb_build_array('agent', OLD."agent_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('device', NEW."device_id"::text), jsonb_build_array('agent', NEW."agent_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "device_agent_line" FOR EACH ROW EXECUTE FUNCTION "app_sync_device_agent_line"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "device_agent_line" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."claimed_at" IS DISTINCT FROM NEW."claimed_at" OR OLD."settled_at" IS DISTINCT FROM NEW."settled_at" OR OLD."exit_code" IS DISTINCT FROM NEW."exit_code" OR OLD."launch_step" IS DISTINCT FROM NEW."launch_step") EXECUTE FUNCTION "app_sync_device_agent_line"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_github_personal_token"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('account-inbox', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('account-inbox', NEW."user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', OLD."user_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', NEW."user_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'github_personal_token',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "github_personal_token" FOR EACH ROW EXECUTE FUNCTION "app_sync_github_personal_token"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "github_personal_token" FOR EACH ROW WHEN (OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."key_version" IS DISTINCT FROM NEW."key_version" OR OLD."hint" IS DISTINCT FROM NEW."hint" OR OLD."github_user_id" IS DISTINCT FROM NEW."github_user_id" OR OLD."github_login" IS DISTINCT FROM NEW."github_login" OR OLD."expires_at" IS DISTINCT FROM NEW."expires_at" OR OLD."status" IS DISTINCT FROM NEW."status" OR OLD."status_at" IS DISTINCT FROM NEW."status_at" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_github_personal_token"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_sandbox_request"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('device', OLD."device_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('device', NEW."device_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "sandbox_request" FOR EACH ROW EXECUTE FUNCTION "app_sync_sandbox_request"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "sandbox_request" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."sandbox_name" IS DISTINCT FROM NEW."sandbox_name" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."claimed_at" IS DISTINCT FROM NEW."claimed_at" OR OLD."answered_at" IS DISTINCT FROM NEW."answered_at") EXECUTE FUNCTION "app_sync_sandbox_request"();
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "slack_installation" FOR EACH ROW WHEN (OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."team_id" IS DISTINCT FROM NEW."team_id" OR OLD."team_name" IS DISTINCT FROM NEW."team_name" OR OLD."team_url" IS DISTINCT FROM NEW."team_url" OR OLD."default_repository" IS DISTINCT FROM NEW."default_repository" OR OLD."linked_by_user_id" IS DISTINCT FROM NEW."linked_by_user_id" OR OLD."bot_key_version" IS DISTINCT FROM NEW."bot_key_version" OR OLD."bot_user_id" IS DISTINCT FROM NEW."bot_user_id" OR OLD."bot_scopes" IS DISTINCT FROM NEW."bot_scopes" OR OLD."bot_id" IS DISTINCT FROM NEW."bot_id" OR OLD."app_id" IS DISTINCT FROM NEW."app_id" OR OLD."enterprise_id" IS DISTINCT FROM NEW."enterprise_id" OR OLD."is_enterprise_install" IS DISTINCT FROM NEW."is_enterprise_install" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_slack_installation"();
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "workspace_environment_variable" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."key_version" IS DISTINCT FROM NEW."key_version" OR OLD."secret" IS DISTINCT FROM NEW."secret" OR OLD."created_by" IS DISTINCT FROM NEW."created_by" OR OLD."updated_by" IS DISTINCT FROM NEW."updated_by" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_workspace_environment_variable"();
