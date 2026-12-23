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
			LOCK TABLE "agent", "task" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "agent"
	ADD CONSTRAINT "agent_context_window_known" CHECK ("context_window" in ('standard', 'long')) NOT VALID,
	ADD CONSTRAINT "agent_manager_role_known" CHECK ("manager_role" in ('chief_of_staff')) NOT VALID,
	ADD CONSTRAINT "agent_manager_template_known" CHECK ("manager_template" in ('backend', 'frontend', 'mobile', 'devops', 'qa', 'security')) NOT VALID,
	ADD CONSTRAINT "agent_author_known" CHECK ("author" in ('developer', 'app-unlinked', 'app-no-push', 'app-automation', 'app-unread', 'token', 'app-chosen')) NOT VALID,
	ADD CONSTRAINT "agent_github_access_known" CHECK ("github_access" in ('app', 'token')) NOT VALID,
	ADD CONSTRAINT "agent_payer_known" CHECK ("payer" in ('claude_plan', 'chatgpt_plan', 'gemini_plan', 'api_key', 'app', 'mac_sign_in')) NOT VALID,
	ADD CONSTRAINT "agent_visibility_known" CHECK ("visibility" in ('public', 'private')) NOT VALID,
	ADD CONSTRAINT "agent_kind_known" CHECK ("kind" in ('coder', 'manager', 'pilot')) NOT VALID,
	ADD CONSTRAINT "agent_machine_known" CHECK ("machine" in ('vercel', 'device')) NOT VALID,
	ADD CONSTRAINT "agent_sandbox_provider_known" CHECK ("sandbox_provider" in ('vercel', 'sail', 'instabox', 'host')) NOT VALID,
	ADD CONSTRAINT "agent_permission_mode_known" CHECK ("permission_mode" in ('full_access', 'ask', 'auto')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "task"
	ADD CONSTRAINT "task_mode_known" CHECK ("mode" in ('agent', 'pilot')) NOT VALID,
	ADD CONSTRAINT "task_status_known" CHECK ("status" in ('backlog', 'todo', 'in-progress', 'done', 'canceled')) NOT VALID,
	ADD CONSTRAINT "task_priority_known" CHECK ("priority" in ('none', 'urgent', 'high', 'medium', 'low')) NOT VALID,
	ADD CONSTRAINT "task_visibility_known" CHECK ("visibility" in ('public', 'private')) NOT VALID,
	ADD CONSTRAINT "task_creator_actor_known" CHECK ("creator_actor" in ('developer', 'agent')) NOT VALID,
	ADD CONSTRAINT "task_github_access_known" CHECK ("github_access" in ('app', 'token')) NOT VALID;
