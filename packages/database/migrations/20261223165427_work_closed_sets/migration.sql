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
			LOCK TABLE "agent_approval", "agent_boot", "agent_browser_tab", "agent_milestone", "agent_pull_request", "agent_queue", "agent_runner_record", "agent_sandbox", "agent_sandbox_beat", "automation", "automation_run", "base_snapshot", "chief_of_staff_round", "description_comment", "description_comment_thread", "description_revision", "inbox_message", "manager_member", "pull_request_chapters", "sandbox_namespace_record", "sandbox_request", "workspace_repository_run_action", "workspace_repository_setup", "workspace_sandbox_script_run" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "agent_approval"
	ADD CONSTRAINT "agent_approval_status_known" CHECK ("status" in ('pending', 'allowed', 'allowed_for_agent', 'denied', 'expired')) NOT VALID,
	ADD CONSTRAINT "agent_approval_settled_by_known" CHECK ("settled_by" in ('member', 'message', 'stop', 'ended')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_boot"
	ADD CONSTRAINT "agent_boot_phase_known" CHECK ("phase" in ('starting', 'building', 'handing-off', 'ready', 'failed')) NOT VALID,
	ADD CONSTRAINT "agent_boot_failure_known" CHECK ("failure" in ('machine-unavailable', 'checkout-failed', 'sandbox-refused', 'credential-missing', 'mac-away', 'mac-unstarted', 'no-response')) NOT VALID,
	ADD CONSTRAINT "agent_boot_step_known" CHECK ("step" in ('sandbox', 'repository', 'agent')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_browser_tab"
	ADD CONSTRAINT "agent_browser_tab_opened_by_known" CHECK ("opened_by" in ('agent', 'member')) NOT VALID,
	ADD CONSTRAINT "agent_browser_tab_cursor_kind_known" CHECK ("cursor_kind" in ('move', 'click', 'type')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_milestone"
	ADD CONSTRAINT "agent_milestone_kind_known" CHECK ("kind" in ('started', 'failed', 'continued', 'pull-request-opened', 'checks-failed', 'checks-rerun', 'checks-passed', 'reviewed', 'queued', 'dequeued', 'merged', 'closed')) NOT VALID,
	ADD CONSTRAINT "agent_milestone_review_known" CHECK ("review" in ('approved', 'changes-requested', 'dismissed', 'commented', 'requested')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_pull_request"
	ADD CONSTRAINT "agent_pull_request_state_known" CHECK ("state" in ('open', 'draft', 'merged', 'closed')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_queue"
	ADD CONSTRAINT "agent_queue_paused_because_known" CHECK ("paused_because" in ('stopped', 'turn-failed', 'refused', 'boot-failed')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_runner_record"
	ADD CONSTRAINT "agent_runner_record_permission_mode_known" CHECK ("permission_mode" in ('full_access', 'ask', 'auto')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_sandbox"
	ADD CONSTRAINT "agent_sandbox_state_known" CHECK ("state" in ('live', 'releasing', 'released')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_sandbox_beat"
	ADD CONSTRAINT "agent_sandbox_beat_kind_known" CHECK ("kind" in ('terminal', 'forward', 'view', 'chat', 'copy')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "automation"
	ADD CONSTRAINT "automation_scope_known" CHECK ("scope" in ('personal', 'workspace')) NOT VALID,
	ADD CONSTRAINT "automation_paused_for_known" CHECK ("paused_for" in ('failures', 'idle')) NOT VALID,
	ADD CONSTRAINT "automation_trigger_kind_known" CHECK ("trigger_kind" in ('schedule', 'github', 'webhook', 'integration')) NOT VALID,
	ADD CONSTRAINT "automation_target_kind_known" CHECK ("target_kind" in ('new-agent', 'same-agent')) NOT VALID,
	ADD CONSTRAINT "automation_runs_on_machine_known" CHECK ("runs_on_machine" in ('vercel', 'device')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "automation_run"
	ADD CONSTRAINT "automation_run_status_known" CHECK ("status" in ('queued', 'started', 'skipped', 'failed')) NOT VALID,
	ADD CONSTRAINT "automation_run_reason_known" CHECK ("reason" in ('concurrency', 'daily-cap', 'plan-unreachable', 'creator-left', 'manager-unreachable', 'no-repository', 'repository-unreachable', 'github-sign-in', 'model', 'credential-missing', 'unavailable', 'repository-changed', 'paused', 'missed', 'agent-gone', 'same-subject', 'agent-replaced')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "base_snapshot"
	ADD CONSTRAINT "base_snapshot_state_known" CHECK ("state" in ('building', 'ready', 'expired', 'failed')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "chief_of_staff_round"
	ADD CONSTRAINT "chief_of_staff_round_mode_known" CHECK ("mode" in ('off', 'mornings', 'dynamic')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "description_comment"
	ADD CONSTRAINT "description_comment_kind_known" CHECK ("kind" in ('comment', 'asked', 'resolved', 'reopened')) NOT VALID,
	ADD CONSTRAINT "description_comment_actor_known" CHECK ("actor" in ('member', 'agent')) NOT VALID,
	ADD CONSTRAINT "description_comment_asked_actor_known" CHECK ("asked_actor" in ('member', 'agent')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "description_comment_thread"
	ADD CONSTRAINT "description_comment_thread_scope_known" CHECK ("scope" in ('words', 'block', 'element', 'page', 'media')) NOT VALID,
	ADD CONSTRAINT "description_comment_thread_status_known" CHECK ("status" in ('open', 'resolved')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "description_revision"
	ADD CONSTRAINT "description_revision_actor_known" CHECK ("actor" in ('developer', 'agent', 'earlier')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "inbox_message"
	ADD CONSTRAINT "inbox_message_author_known" CHECK ("author" in ('member', 'agent')) NOT VALID,
	ADD CONSTRAINT "inbox_message_intent_known" CHECK ("intent" in ('ask', 'answer', 'result', 'alert', 'quiet')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "manager_member"
	ADD CONSTRAINT "manager_member_role_known" CHECK ("role" in ('owner', 'member')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "pull_request_chapters"
	ADD CONSTRAINT "pull_request_chapters_status_known" CHECK ("status" in ('generating', 'ready', 'failed')) NOT VALID,
	ADD CONSTRAINT "pull_request_chapters_failure_kind_known" CHECK ("failure_kind" in ('too_large', 'timeout', 'model_refused', 'invalid_answer', 'unexpected')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "sandbox_namespace_record"
	ADD CONSTRAINT "sandbox_namespace_record_kind_known" CHECK ("kind" in ('sandbox', 'snapshot')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "sandbox_request"
	ADD CONSTRAINT "sandbox_request_kind_known" CHECK ("kind" in ('create', 'start', 'stop', 'pause', 'resume', 'delete', 'get', 'run', 'start_command', 'write_stdin', 'command_exit', 'stderr_tail', 'kill', 'write_files', 'set_branch_point', 'report', 'publish_seed', 'delete_seed')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workspace_repository_run_action"
	ADD CONSTRAINT "workspace_repository_run_action_available_in_known" CHECK ("available_in" in ('both', 'cloud', 'local')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workspace_repository_setup"
	ADD CONSTRAINT "workspace_repository_setup_kind_known" CHECK ("kind" in ('setup', 'archive')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workspace_sandbox_script_run"
	ADD CONSTRAINT "workspace_sandbox_script_run_script_known" CHECK ("script" in ('install', 'setup', 'archive')) NOT VALID;
