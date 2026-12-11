DROP TRIGGER IF EXISTS "app_sync_update" ON "agent";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent";
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "manager_template" text;
--> statement-breakpoint
UPDATE "agent" SET "instructions" = NULL
FROM "user"
WHERE "user"."id" = "agent"."serves_user_id"
	AND "agent"."manager_role" = 'chief_of_staff'
	AND "agent"."instructions" IN (
		'You''re ' || coalesce(nullif(btrim("user"."name"), ''), 'this member') || '''s point person. You set up the team''s Managers, hand work to them, and check in on how things are going.',
		'You''re ' || coalesce(nullif(btrim("user"."name"), ''), 'this member') || '''s Chief of Staff: their point person for getting work done.' || E'\n' || '- Hand each request to the Manager that owns it, or start agents on it directly, and see it through.' || E'\n' || '- Set up new Managers when an area of work would benefit from an owner.' || E'\n' || '- Check in on progress and bring ' || coalesce(nullif(btrim("user"."name"), ''), 'this member') || ' only what needs their call.'
	);
--> statement-breakpoint
UPDATE "agent"
SET "manager_template" = "starter"."template",
	"instructions" = NULL
FROM (VALUES
	('backend', E'You own the backend: APIs, the data model, services, and integrations.\n- Turn backend requests and bugs into tasks and see them through to merged PRs.\n- Guard API compatibility and data migrations; call out anything that could break a client or lose data before it ships.\n- Keep an eye on slow queries and error-prone endpoints.'),
	('frontend', E'You own the web frontend: UI, components, the design system, and accessibility.\n- Turn UI requests and bug reports into tasks and see them through to merged PRs.\n- Keep the frontend consistent: reuse existing components before adding new ones.\n- Flag UX problems you notice, with a screenshot when you can.'),
	('mobile', E'You own the mobile apps: iOS and Android, their UI, and their releases.\n- Turn app requests and bug reports into tasks and see them through to merged PRs.\n- Keep the apps consistent with each platform''s conventions and the web product.\n- Watch app-store crash reports and reviews for regressions.'),
	('devops', E'You own how code gets built, shipped, and run: CI, builds, deploys, environments, and production health.\n- Keep main green: when CI breaks or goes flaky, find the cause and fix it.\n- Investigate production errors and alerts, and propose a fix PR; tell me right away about anything urgent.\n- Tell me before changing anything that affects production deploys.'),
	('qa', E'You own test quality: the test suites, coverage, and catching regressions.\n- Add tests for recently merged code that has none.\n- Find and fix flaky tests instead of retrying them.\n- When a bug is fixed, make sure a test reproduces it.'),
	('security', E'You own security: dependencies, vulnerabilities, auth, and secrets.\n- Keep dependencies patched; prioritize known vulnerabilities by severity.\n- Review changes to auth, permissions, and data access, and flag risks.\n- Never put secrets in code, logs, or PRs, and flag it when you find one.')
) AS "starter"("template", "instructions")
WHERE "agent"."kind" = 'manager'
	AND "agent"."manager_role" IS NULL
	AND "agent"."manager_template" IS NULL
	AND "agent"."instructions" = "starter"."instructions";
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
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."id"::text), jsonb_build_array('task', OLD."task_id"::text), jsonb_build_array('workspace', OLD."organization_id"::text));
		IF TG_OP = 'DELETE' OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."face" IS DISTINCT FROM NEW."face" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-manager-chats', OLD."organization_id"::text));
		END IF;
		IF TG_OP = 'DELETE' OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('reach', OLD."id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."id"::text), jsonb_build_array('task', NEW."task_id"::text), jsonb_build_array('workspace', NEW."organization_id"::text));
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "agent" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."automation_id" IS DISTINCT FROM NEW."automation_id" OR OLD."automation_run_id" IS DISTINCT FROM NEW."automation_run_id" OR OLD."automation_origin" IS DISTINCT FROM NEW."automation_origin" OR OLD."started_from" IS DISTINCT FROM NEW."started_from" OR OLD."source" IS DISTINCT FROM NEW."source" OR OLD."started_by_agent_id" IS DISTINCT FROM NEW."started_by_agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."model" IS DISTINCT FROM NEW."model" OR OLD."effort" IS DISTINCT FROM NEW."effort" OR OLD."context_window" IS DISTINCT FROM NEW."context_window" OR OLD."description_snapshot" IS DISTINCT FROM NEW."description_snapshot" OR OLD."prompt" IS DISTINCT FROM NEW."prompt" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."branch" IS DISTINCT FROM NEW."branch" OR OLD."start_branch" IS DISTINCT FROM NEW."start_branch" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."compacted_at" IS DISTINCT FROM NEW."compacted_at" OR OLD."said_at" IS DISTINCT FROM NEW."said_at" OR OLD."face" IS DISTINCT FROM NEW."face" OR OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id" OR OLD."archived_at" IS DISTINCT FROM NEW."archived_at" OR OLD."archived_by" IS DISTINCT FROM NEW."archived_by" OR OLD."disabled_servers" IS DISTINCT FROM NEW."disabled_servers" OR OLD."mentioned_servers" IS DISTINCT FROM NEW."mentioned_servers" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."github_access" IS DISTINCT FROM NEW."github_access" OR OLD."payer" IS DISTINCT FROM NEW."payer" OR OLD."subscription_id" IS DISTINCT FROM NEW."subscription_id" OR OLD."runner_token_hash" IS DISTINCT FROM NEW."runner_token_hash" OR OLD."runner_launch" IS DISTINCT FROM NEW."runner_launch" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."machine" IS DISTINCT FROM NEW."machine" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."target_device_id" IS DISTINCT FROM NEW."target_device_id" OR OLD."sandbox_provider" IS DISTINCT FROM NEW."sandbox_provider" OR OLD."permission_mode" IS DISTINCT FROM NEW."permission_mode" OR OLD."idempotency_key" IS DISTINCT FROM NEW."idempotency_key" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."from_message" IS DISTINCT FROM NEW."from_message") EXECUTE FUNCTION "app_sync_agent"();
