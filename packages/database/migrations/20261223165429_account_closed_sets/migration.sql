-- One LOCK, retried under a short lock_timeout and holding nothing between tries, as 20261029021951 does.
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
			LOCK TABLE "account_chatgpt_device_login", "account_gemini_plan_login", "account_preference", "account_provider_key", "account_view_choice", "custom_mcp_server", "github_installation", "github_personal_token", "integration_connection", "integration_install_intent", "integration_installation", "slack_agent_thread", "workspace_member_preference" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "account_chatgpt_device_login"
	ADD CONSTRAINT "account_chatgpt_device_login_outcome_known" CHECK ("outcome" in ('connected', 'expired', 'refused')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login"
	ADD CONSTRAINT "account_gemini_plan_login_outcome_known" CHECK ("outcome" in ('connected', 'expired', 'refused')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "account_preference"
	ADD CONSTRAINT "account_preference_link_open_known" CHECK ("link_open" in ('browser', 'mac-app')) NOT VALID,
	ADD CONSTRAINT "account_preference_pull_request_open_known" CHECK ("pull_request_open" in ('app', 'github')) NOT VALID,
	ADD CONSTRAINT "account_preference_agent_enter_known" CHECK ("agent_enter" in ('steer', 'queue')) NOT VALID,
	ADD CONSTRAINT "account_preference_commit_author_known" CHECK ("commit_author" in ('developer-with-app', 'developer', 'app-with-developer', 'app')) NOT VALID,
	ADD CONSTRAINT "account_preference_agent_permission_mode_known" CHECK ("agent_permission_mode" in ('full_access', 'ask', 'auto')) NOT VALID,
	ADD CONSTRAINT "account_preference_working_style_known" CHECK ("working_style" in ('check-with-me', 'balanced', 'autonomous')) NOT VALID,
	ADD CONSTRAINT "account_preference_sound_when_known" CHECK ("sound_when" in ('off', 'background', 'always')) NOT VALID,
	ADD CONSTRAINT "account_preference_completion_sound_known" CHECK ("completion_sound" in ('chime', 'done', 'knock', 'question', 'ping', 'marimba', 'pop', 'bell', 'glass', 'droplet', 'soft', 'doorbell', 'coin', 'level-up', 'train-horn', 'quack', 'typewriter', 'custom', 'custom-ask')) NOT VALID,
	ADD CONSTRAINT "account_preference_ask_sound_known" CHECK ("ask_sound" in ('chime', 'done', 'knock', 'question', 'ping', 'marimba', 'pop', 'bell', 'glass', 'droplet', 'soft', 'doorbell', 'coin', 'level-up', 'train-horn', 'quack', 'typewriter', 'custom', 'custom-ask')) NOT VALID,
	ADD CONSTRAINT "account_preference_voice_known" CHECK ("voice" in ('alloy', 'ash', 'ballad', 'beacon', 'bossa', 'brise', 'cedar', 'cinder', 'coral', 'delta', 'echo', 'flitz', 'gleam', 'harema', 'juni', 'marin', 'meridian', 'nira', 'noeul', 'nuri', 'quartz', 'ripple', 'sage', 'shida', 'shimmer', 'sillage', 'stone', 'tempo', 'verse', 'vesper', 'willow')) NOT VALID,
	ADD CONSTRAINT "account_preference_diff_layout_known" CHECK ("diff_layout" in ('unified', 'split')) NOT VALID,
	ADD CONSTRAINT "account_preference_diff_indicators_known" CHECK ("diff_indicators" in ('classic', 'bars', 'none')) NOT VALID,
	ADD CONSTRAINT "account_preference_inline_diff_known" CHECK ("inline_diff" in ('word-alt', 'word', 'char', 'none')) NOT VALID,
	ADD CONSTRAINT "account_preference_agent_context_window_known" CHECK ("agent_context_window" in ('standard', 'long')) NOT VALID,
	ADD CONSTRAINT "account_preference_runs_on_machine_known" CHECK ("runs_on_machine" in ('vercel', 'device')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "account_provider_key"
	ADD CONSTRAINT "account_provider_key_provider_known" CHECK ("provider" in ('anthropic', 'openai', 'cursor', 'google')) NOT VALID,
	ADD CONSTRAINT "account_provider_key_kind_known" CHECK ("kind" in ('api_key', 'claude_setup_token', 'chatgpt_oauth', 'gemini_plan')) NOT VALID,
	ADD CONSTRAINT "account_provider_key_status_known" CHECK ("status" in ('verified', 'invalid', 'quota_exceeded', 'unreadable', 'unverified', 'limit_reached', 'ineligible')) NOT VALID,
	ADD CONSTRAINT "account_provider_key_fast_access_known" CHECK ("fast_access" in ('enabled', 'not_enabled')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "account_view_choice"
	ADD CONSTRAINT "account_view_choice_key_known" CHECK ("key" in ('managerSort', 'sidebarTaskView', 'sidebarFoldedGroups', 'sidebarPinnedFolded', 'sidebarFollowingFolded', 'sidebarTasksFolded', 'sidebarManagersFolded', 'sidebarFoldedSections', 'sidebarOpenedTasks', 'sidebarOpenedManagers', 'inboxShow', 'inboxWhose', 'inboxPinnedFirst', 'inboxFoldedRuns', 'automationsFolded', 'tasksFilter', 'tasksPageView', 'tasksListDisplay', 'tasksBoardDisplay', 'tasksListFolds', 'automationsOrder', 'archivedAgentsOpen', 'conversationFilters', 'findDetails', 'mergeMethods', 'followOffersDeclined', 'failedRunsSeen', 'recentSectionIcons', 'recentManagerFaces')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "custom_mcp_server"
	ADD CONSTRAINT "custom_mcp_server_auth_known" CHECK ("auth" in ('none', 'header', 'oauth')) NOT VALID,
	ADD CONSTRAINT "custom_mcp_server_status_known" CHECK ("status" in ('connected', 'sign-in', 'expired', 'draft')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "github_installation"
	ADD CONSTRAINT "github_installation_account_type_known" CHECK ("account_type" in ('User', 'Organization')) NOT VALID,
	ADD CONSTRAINT "github_installation_status_known" CHECK ("status" in ('active', 'suspended', 'deleted')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "github_personal_token"
	ADD CONSTRAINT "github_personal_token_status_known" CHECK ("status" in ('verified', 'invalid', 'unreadable')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "integration_connection"
	ADD CONSTRAINT "integration_connection_provider_known" CHECK ("provider" in ('executor', 'github', 'gmail', 'google-calendar', 'google-drive', 'granola', 'linear', 'mercury', 'neon', 'notion', 'posthog', 'resend', 'sentry', 'slack', 'stripe', 'supabase', 'vercel', 'ycombinator')) NOT VALID,
	ADD CONSTRAINT "integration_connection_status_known" CHECK ("status" in ('pending', 'connected', 'expired')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "integration_install_intent"
	ADD CONSTRAINT "integration_install_intent_provider_known" CHECK ("provider" in ('sentry', 'slack', 'linear', 'slack_manager', 'slack_member')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "integration_installation"
	ADD CONSTRAINT "integration_installation_provider_known" CHECK ("provider" in ('sentry', 'slack', 'linear')) NOT VALID,
	ADD CONSTRAINT "integration_installation_status_known" CHECK ("status" in ('active', 'deleted')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "slack_agent_thread"
	ADD CONSTRAINT "slack_agent_thread_origin_known" CHECK ("origin" in ('start', 'run_result', 'agent_post', 'manager_app')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workspace_member_preference"
	ADD CONSTRAINT "workspace_member_preference_agent_context_window_known" CHECK ("agent_context_window" in ('standard', 'long')) NOT VALID,
	ADD CONSTRAINT "workspace_member_preference_agent_permission_mode_known" CHECK ("agent_permission_mode" in ('full_access', 'ask', 'auto')) NOT VALID,
	ADD CONSTRAINT "workspace_member_preference_working_style_known" CHECK ("working_style" in ('check-with-me', 'balanced', 'autonomous')) NOT VALID,
	ADD CONSTRAINT "workspace_member_preference_voice_known" CHECK ("voice" in ('alloy', 'ash', 'ballad', 'beacon', 'bossa', 'brise', 'cedar', 'cinder', 'coral', 'delta', 'echo', 'flitz', 'gleam', 'harema', 'juni', 'marin', 'meridian', 'nira', 'noeul', 'nuri', 'quartz', 'ripple', 'sage', 'shida', 'shimmer', 'sillage', 'stone', 'tempo', 'verse', 'vesper', 'willow')) NOT VALID;
