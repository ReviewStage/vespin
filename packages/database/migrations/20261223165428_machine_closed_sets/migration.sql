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
			LOCK TABLE "device", "device_agent_line", "device_agent_request", "device_login_limit", "host_pairing", "host_sandbox", "machine_command", "machine_command_ask", "push_device" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "device"
	ADD CONSTRAINT "device_platform_known" CHECK ("platform" in ('darwin', 'linux')) NOT VALID,
	ADD CONSTRAINT "device_arch_known" CHECK ("arch" in ('arm64', 'x64')) NOT VALID,
	ADD CONSTRAINT "device_capabilities_known" CHECK ("capabilities" <@ array['discard', 'github-sign-in', 'permission-modes', 'restore-checkout', 'diff-checkout', 'keeps-identity', 'account-credentials', 'account-credentials-full-access', 'upload-file', 'fetch-file', 'runs-vms', 'vm-seeds']::text[]) NOT VALID,
	ADD CONSTRAINT "device_setup_known" CHECK ("setup" in ('preparing', 'failed')) NOT VALID,
	ADD CONSTRAINT "device_vms_unavailable_known" CHECK ("vms_unavailable" in ('no-kvm', 'kvm-not-openable', 'smolvm-failed', 'boot-failed', 'root-linux', 'unsupported-platform')) NOT VALID,
	ADD CONSTRAINT "device_update_phase_known" CHECK ("update_phase" in ('waiting', 'updating', 'failed')) NOT VALID,
	ADD CONSTRAINT "device_command_mode_known" CHECK ("command_mode" in ('never', 'ask', 'always')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "device_agent_line"
	ADD CONSTRAINT "device_agent_line_kind_known" CHECK ("kind" in ('launch', 'message', 'stop', 'retune', 'files', 'discard', 'restore')) NOT VALID,
	ADD CONSTRAINT "device_agent_line_launch_step_known" CHECK ("launch_step" in ('preparing', 'fetching', 'starting')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "device_agent_request"
	ADD CONSTRAINT "device_agent_request_kind_known" CHECK ("kind" in ('read_file', 'diff_checkout', 'probe_file', 'upload_file', 'fetch_file')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "device_login_limit"
	ADD CONSTRAINT "device_login_limit_runtime_known" CHECK ("runtime" in ('eve', 'claude_code', 'codex', 'cursor', 'gemini')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "host_pairing"
	ADD CONSTRAINT "host_pairing_platform_known" CHECK ("platform" in ('darwin', 'linux')) NOT VALID,
	ADD CONSTRAINT "host_pairing_arch_known" CHECK ("arch" in ('arm64', 'x64')) NOT VALID,
	ADD CONSTRAINT "host_pairing_status_known" CHECK ("status" in ('pending', 'approved', 'denied')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "host_sandbox"
	ADD CONSTRAINT "host_sandbox_kind_known" CHECK ("kind" in ('agent', 'workspace-source')) NOT VALID,
	ADD CONSTRAINT "host_sandbox_arch_known" CHECK ("arch" in ('arm64', 'x64')) NOT VALID,
	ADD CONSTRAINT "host_sandbox_desired_state_known" CHECK ("desired_state" in ('creating', 'running', 'stopped', 'deleted')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "machine_command"
	ADD CONSTRAINT "machine_command_kind_known" CHECK ("kind" in ('shell', 'computer', 'app-icon')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "machine_command_ask"
	ADD CONSTRAINT "machine_command_ask_decision_known" CHECK ("decision" in ('allow-once', 'allow-always', 'deny')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "push_device"
	ADD CONSTRAINT "push_device_environment_known" CHECK ("environment" in ('sandbox', 'production')) NOT VALID,
	ADD CONSTRAINT "push_device_notify_known" CHECK ("notify" in ('away', 'always', 'never')) NOT VALID;
