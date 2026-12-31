-- "account_preference" is declared no longer, and this release reads and writes "user"."preferences" in its place, but
-- the release before it still reads and writes the table while this one migrates. The next release's migration drops
-- it (apps/web/server/README.md, "Dropping a column").
-- A key "user"."preferences" already holds wins, so running this again changes nothing. A null column is an unset key.
UPDATE "user" SET "preferences" = "stored"."keys" || "user"."preferences"
FROM (
	SELECT "row" ->> 'user_id' AS "user_id", jsonb_object_agg(
		"field"."key",
		CASE "field"."column"
			WHEN 'updated_at' THEN to_jsonb(to_char(("row" ->> 'updated_at')::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
			ELSE "row" -> "field"."column"
		END
	) AS "keys"
	FROM (SELECT to_jsonb("account_preference") AS "row" FROM "account_preference") AS "rows"
	CROSS JOIN (VALUES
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
	GROUP BY "row" ->> 'user_id'
) AS "stored"
WHERE "user"."id" = "stored"."user_id";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION workspace_member_preference_copy_on_join() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "workspace_member_preference" ("organization_id", "user_id", "agent_model", "agent_effort", "agent_context_window", "agent_permission_mode", "working_style", "voice", "updated_at")
  SELECT NEW."organization_id", NEW."user_id", p."agent_model", p."agent_effort", p."agent_context_window", p."agent_permission_mode", p."working_style", p."voice", p."updated_at"
  FROM "workspace_member_preference" p
  WHERE p."user_id" = NEW."user_id" AND p."organization_id" = home_workspace_of(NEW."user_id", NEW."organization_id")
  UNION ALL
  SELECT NEW."organization_id", NEW."user_id", u."preferences" ->> 'agentModel', u."preferences" ->> 'agentEffort', u."preferences" ->> 'agentContextWindow', u."preferences" ->> 'agentPermissionMode', u."preferences" ->> 'workingStyle', u."preferences" ->> 'voice', (u."preferences" ->> 'updatedAt')::timestamptz
  FROM "user" u
  WHERE u."id" = NEW."user_id" AND home_workspace_of(NEW."user_id", NEW."organization_id") IS NULL
    AND u."preferences" ?| ARRAY['agentModel', 'agentEffort', 'agentContextWindow', 'agentPermissionMode', 'workingStyle', 'voice']
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "account_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "account_preference";
