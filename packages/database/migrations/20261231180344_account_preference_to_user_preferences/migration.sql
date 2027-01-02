-- "account_preference" is declared no longer, and this release reads and writes "user"."preferences" in its place, but
-- the release before it still reads and writes the table while this one migrates, so a trigger carries its writes over.
-- The next release's migration drops the table and both functions (apps/web/server/README.md, "Dropping a column").
-- Live traffic uses both tables, so they are locked together, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "account_preference" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "account_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "account_preference";
--> statement-breakpoint
-- A row's set columns under their "preferences" keys. It takes the row as jsonb, so a column already dropped is unset.
CREATE OR REPLACE FUNCTION "account_preference_keys"("row" jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
	SELECT coalesce(jsonb_object_agg(
		"field"."key",
		CASE "field"."column"
			WHEN 'updated_at' THEN to_jsonb(to_char(("row" ->> 'updated_at')::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
			ELSE "row" -> "field"."column"
		END
	), '{}')
	FROM (VALUES
		('link_open', 'linkOpen'),
		('pull_request_open', 'pullRequestOpen'),
		('agent_enter', 'agentEnter'),
		('commit_author', 'commitAuthor'),
		('agent_permission_mode', 'agentPermissionMode'),
		('working_style', 'workingStyle'),
		('setup_finished', 'setupFinished'),
		('setup_place', 'setupPlace'),
		('sound_when', 'soundWhen'),
		('completion_sound', 'completionSound'),
		('ask_sound', 'askSound'),
		('voice', 'voice'),
		('turn_notifications', 'turnNotifications'),
		('onboarding_survey', 'onboardingSurvey'),
		('intros_seen', 'introsSeen'),
		('tips_seen', 'tipsSeen'),
		('github_wakes_off', 'githubWakesOff'),
		('new_agent_servers_off', 'newAgentServersOff'),
		('workspace_order', 'workspaceOrder'),
		('inbox', 'inbox'),
		('show_tips', 'showTips'),
		('developer_mode', 'developerMode'),
		('line_numbers', 'lineNumbers'),
		('word_wrap', 'wordWrap'),
		('diff_layout', 'diffLayout'),
		('diff_indicators', 'diffIndicators'),
		('inline_diff', 'inlineDiff'),
		('diff_backgrounds', 'diffBackgrounds'),
		('diff_dark_theme', 'diffDarkTheme'),
		('diff_light_theme', 'diffLightTheme'),
		('diff_font', 'diffFont'),
		('diff_ligatures', 'diffLigatures'),
		('diff_minimize_comments', 'diffMinimizeComments'),
		('agent_model', 'agentModel'),
		('agent_effort', 'agentEffort'),
		('agent_context_window', 'agentContextWindow'),
		('chapters_model', 'chaptersModel'),
		('experiments', 'experiments'),
		('slack_notifications', 'slackNotifications'),
		('runs_on_machine', 'runsOnMachine'),
		('runs_on_device_id', 'runsOnDeviceId'),
		('updated_at', 'updatedAt')
	) AS "field"("column", "key")
	WHERE jsonb_typeof("row" -> "field"."column") <> 'null'
$$;
--> statement-breakpoint
-- Carries only the columns a write changed, since the row lacks what this release wrote. As in this release's own
-- writes, "experiments" merges by key, and "introsSeen" and "tipsSeen" are unions.
CREATE OR REPLACE FUNCTION "account_preference_carry_over"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	was jsonb := CASE WHEN TG_OP = 'UPDATE' THEN "account_preference_keys"(to_jsonb(OLD)) ELSE '{}' END;
	now_is jsonb := "account_preference_keys"(to_jsonb(NEW));
BEGIN
	UPDATE "user" SET "preferences" = "preferences"
		- ARRAY(SELECT jsonb_object_keys(was) EXCEPT SELECT jsonb_object_keys(now_is))
		|| (
			SELECT coalesce(jsonb_object_agg("written"."key", CASE
				WHEN "written"."key" = 'experiments' THEN coalesce("preferences" -> 'experiments', '{}') || "written"."value"
				WHEN "written"."key" IN ('introsSeen', 'tipsSeen') THEN (
					SELECT to_jsonb(jsonb_agg("seen"."id" ORDER BY "seen"."id")::text) FROM (
						SELECT jsonb_array_elements_text(coalesce("preferences" ->> "written"."key", '[]')::jsonb) AS "id"
						UNION SELECT jsonb_array_elements_text(("written"."value" #>> '{}')::jsonb)
					) AS "seen"
				)
				ELSE "written"."value"
			END), '{}')
			FROM jsonb_each(now_is) AS "written"
			WHERE "written"."value" IS DISTINCT FROM was -> "written"."key"
		)
	WHERE "id" = NEW."user_id" AND now_is <> was;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "account_preference_carry_over" AFTER INSERT OR UPDATE ON "account_preference" FOR EACH ROW EXECUTE FUNCTION "account_preference_carry_over"();
--> statement-breakpoint
-- The backfill changes nothing a client shows, so "user"'s capture is off for it and logs no row.
DROP TRIGGER IF EXISTS "app_sync_update" ON "user";
--> statement-breakpoint
-- A key "user"."preferences" already holds wins, so running this again changes nothing.
UPDATE "user" SET "preferences" = "account_preference_keys"(to_jsonb("account_preference")) || "user"."preferences"
FROM "account_preference"
WHERE "user"."id" = "account_preference"."user_id";
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "user" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" OR OLD."preferences" IS DISTINCT FROM NEW."preferences") EXECUTE FUNCTION "app_sync_user"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
