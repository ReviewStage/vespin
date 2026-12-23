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
			LOCK TABLE "public"."agent", "public"."agent_delegation", "public"."agent_runner_lease", "public"."agent_runner_record", "public"."agent_boot", "public"."agent_queue", "public"."queued_message", "public"."agent_wakeup", "public"."agent_approval", "public"."account_allowed_command", "public"."agent_follower", "public"."agent_browser_tab", "public"."agent_pull_request", "public"."agent_repository", "public"."agent_desktop_driver", "public"."conversations", "public"."turns", "public"."runner_line", "public"."claude_session_entries", "public"."claude_broken_sessions", "public"."dispatch_waiters", "public"."conversation_usage", "public"."conversation_usage_models", "public"."agent_environment_variable", "public"."agent_milestone", "public"."agent_recording_session", "public"."agent_viewer", "public"."chief_of_staff_round", "public"."manager_member" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."agent" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent" RENAME CONSTRAINT "agent_conversation_id_conversations_id_fkey" TO "agent_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."agent" RENAME CONSTRAINT "agent_subscription_id_account_provider_key_id_fkey" TO "agent_subscription_id_provider_key_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."agent" AS SELECT * FROM "agents"."agent";
--> statement-breakpoint
ALTER TABLE "public"."agent_delegation" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_delegation" RENAME TO "delegation";
--> statement-breakpoint
ALTER TABLE "agents"."delegation" RENAME CONSTRAINT "agent_delegation_child_conversation_id_conversations_id_fkey" TO "delegation_child_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."delegation" RENAME CONSTRAINT "agent_delegation_pkey" TO "delegation_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_delegation" AS SELECT * FROM "agents"."delegation";
--> statement-breakpoint
ALTER TABLE "public"."agent_runner_lease" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_runner_lease" RENAME TO "runner_lease";
--> statement-breakpoint
ALTER TABLE "agents"."runner_lease" RENAME CONSTRAINT "agent_runner_lease_agent_id_agent_id_fkey" TO "runner_lease_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."runner_lease" RENAME CONSTRAINT "agent_runner_lease_pkey" TO "runner_lease_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_runner_lease" AS SELECT * FROM "agents"."runner_lease";
--> statement-breakpoint
ALTER TABLE "public"."agent_runner_record" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_runner_record" RENAME TO "runner_record";
--> statement-breakpoint
ALTER TABLE "agents"."runner_record" RENAME CONSTRAINT "agent_runner_record_user_id_user_id_fkey" TO "runner_record_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."runner_record" RENAME CONSTRAINT "agent_runner_record_agent_id_agent_id_fkey" TO "runner_record_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."runner_record" RENAME CONSTRAINT "agent_runner_record_pkey" TO "runner_record_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_runner_record" AS SELECT * FROM "agents"."runner_record";
--> statement-breakpoint
ALTER TABLE "public"."agent_boot" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_boot" RENAME TO "boot";
--> statement-breakpoint
ALTER TABLE "agents"."boot" RENAME CONSTRAINT "agent_boot_agent_id_agent_id_fkey" TO "boot_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."boot" RENAME CONSTRAINT "agent_boot_pkey" TO "boot_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_boot" AS SELECT * FROM "agents"."boot";
--> statement-breakpoint
ALTER TABLE "public"."agent_queue" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_queue" RENAME TO "queue";
--> statement-breakpoint
ALTER TABLE "agents"."queue" RENAME CONSTRAINT "agent_queue_agent_id_agent_id_fkey" TO "queue_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."queue" RENAME CONSTRAINT "agent_queue_pkey" TO "queue_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_queue" AS SELECT * FROM "agents"."queue";
--> statement-breakpoint
ALTER TABLE "public"."queued_message" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."queued_message" AS SELECT * FROM "agents"."queued_message";
--> statement-breakpoint
ALTER TABLE "public"."agent_wakeup" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_wakeup" RENAME TO "wakeup";
--> statement-breakpoint
ALTER TABLE "agents"."wakeup" RENAME CONSTRAINT "agent_wakeup_agent_id_agent_id_fkey" TO "wakeup_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."wakeup" RENAME CONSTRAINT "agent_wakeup_pkey" TO "wakeup_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_wakeup" AS SELECT * FROM "agents"."wakeup";
--> statement-breakpoint
ALTER TABLE "public"."agent_approval" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_approval" RENAME TO "approval";
--> statement-breakpoint
ALTER TABLE "agents"."approval" RENAME CONSTRAINT "agent_approval_agent_id_agent_id_fkey" TO "approval_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."approval" RENAME CONSTRAINT "agent_approval_conversation_id_conversations_id_fkey" TO "approval_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."approval" RENAME CONSTRAINT "agent_approval_turn_id_turns_id_fkey" TO "approval_turn_id_turn_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."approval" RENAME CONSTRAINT "agent_approval_decided_by_user_id_user_id_fkey" TO "approval_decided_by_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."approval" RENAME CONSTRAINT "agent_approval_pkey" TO "approval_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_approval" AS SELECT * FROM "agents"."approval";
--> statement-breakpoint
ALTER TABLE "public"."account_allowed_command" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."account_allowed_command" RENAME TO "allowed_command";
--> statement-breakpoint
ALTER TABLE "agents"."allowed_command" RENAME CONSTRAINT "account_allowed_command_user_id_user_id_fkey" TO "allowed_command_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."allowed_command" RENAME CONSTRAINT "account_allowed_command_agent_id_agent_id_fkey" TO "allowed_command_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."allowed_command" RENAME CONSTRAINT "account_allowed_command_pkey" TO "allowed_command_pkey";
--> statement-breakpoint
CREATE VIEW "public"."account_allowed_command" AS SELECT * FROM "agents"."allowed_command";
--> statement-breakpoint
ALTER TABLE "public"."agent_follower" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."agent_follower" AS SELECT * FROM "agents"."agent_follower";
--> statement-breakpoint
ALTER TABLE "public"."agent_browser_tab" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_browser_tab" RENAME TO "browser_tab";
--> statement-breakpoint
ALTER TABLE "agents"."browser_tab" RENAME CONSTRAINT "agent_browser_tab_conversation_id_conversations_id_fkey" TO "browser_tab_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."browser_tab" RENAME CONSTRAINT "agent_browser_tab_task_id_task_id_fkey" TO "browser_tab_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."browser_tab" RENAME CONSTRAINT "agent_browser_tab_opened_by_user_id_user_id_fkey" TO "browser_tab_opened_by_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."browser_tab" RENAME CONSTRAINT "agent_browser_tab_driver_user_id_user_id_fkey" TO "browser_tab_driver_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."browser_tab" RENAME CONSTRAINT "agent_browser_tab_pkey" TO "browser_tab_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_browser_tab" AS SELECT * FROM "agents"."browser_tab";
--> statement-breakpoint
ALTER TABLE "public"."agent_pull_request" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."agent_pull_request" AS SELECT * FROM "agents"."agent_pull_request";
--> statement-breakpoint
ALTER TABLE "public"."agent_repository" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."agent_repository" AS SELECT * FROM "agents"."agent_repository";
--> statement-breakpoint
ALTER TABLE "public"."agent_desktop_driver" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_desktop_driver" RENAME TO "desktop_driver";
--> statement-breakpoint
ALTER TABLE "agents"."desktop_driver" RENAME CONSTRAINT "agent_desktop_driver_conversation_id_conversations_id_fkey" TO "desktop_driver_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."desktop_driver" RENAME CONSTRAINT "agent_desktop_driver_driver_user_id_user_id_fkey" TO "desktop_driver_driver_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."desktop_driver" RENAME CONSTRAINT "agent_desktop_driver_pkey" TO "desktop_driver_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_desktop_driver" AS SELECT * FROM "agents"."desktop_driver";
--> statement-breakpoint
ALTER TABLE "public"."conversations" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."conversations" RENAME TO "conversation";
--> statement-breakpoint
ALTER TABLE "agents"."conversation" RENAME CONSTRAINT "conversations_user_id_user_id_fk" TO "conversation_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."conversation" RENAME CONSTRAINT "conversations_parent_conversation_id_conversations_id_fk" TO "conversation_parent_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."conversation" RENAME CONSTRAINT "conversations_pkey" TO "conversation_pkey";
--> statement-breakpoint
CREATE VIEW "public"."conversations" AS SELECT * FROM "agents"."conversation";
--> statement-breakpoint
ALTER TABLE "public"."turns" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."turns" RENAME TO "turn";
--> statement-breakpoint
ALTER TABLE "agents"."turn" RENAME CONSTRAINT "turns_user_id_user_id_fk" TO "turn_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."turn" RENAME CONSTRAINT "turns_conversation_id_conversations_id_fk" TO "turn_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."turn" RENAME CONSTRAINT "turns_pkey" TO "turn_pkey";
--> statement-breakpoint
CREATE VIEW "public"."turns" AS SELECT * FROM "agents"."turn";
--> statement-breakpoint
ALTER TABLE "public"."runner_line" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."runner_line" AS SELECT * FROM "agents"."runner_line";
--> statement-breakpoint
ALTER TABLE "public"."claude_session_entries" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."claude_session_entries" RENAME TO "claude_session_entry";
--> statement-breakpoint
ALTER TABLE "agents"."claude_session_entry" RENAME CONSTRAINT "claude_session_entries_conversation_id_conversations_id_fkey" TO "claude_session_entry_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."claude_session_entry" RENAME CONSTRAINT "claude_session_entries_pkey" TO "claude_session_entry_pkey";
--> statement-breakpoint
CREATE VIEW "public"."claude_session_entries" AS SELECT * FROM "agents"."claude_session_entry";
--> statement-breakpoint
ALTER TABLE "public"."claude_broken_sessions" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."claude_broken_sessions" RENAME TO "claude_broken_session";
--> statement-breakpoint
ALTER TABLE "agents"."claude_broken_session" RENAME CONSTRAINT "claude_broken_sessions_conversation_id_conversations_id_fkey" TO "claude_broken_session_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."claude_broken_session" RENAME CONSTRAINT "claude_broken_sessions_pkey" TO "claude_broken_session_pkey";
--> statement-breakpoint
CREATE VIEW "public"."claude_broken_sessions" AS SELECT * FROM "agents"."claude_broken_session";
--> statement-breakpoint
ALTER TABLE "public"."dispatch_waiters" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."dispatch_waiters" RENAME TO "dispatch_waiter";
--> statement-breakpoint
ALTER TABLE "agents"."dispatch_waiter" RENAME CONSTRAINT "dispatch_waiters_conversation_id_conversations_id_fkey" TO "dispatch_waiter_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "agents"."dispatch_waiter" RENAME CONSTRAINT "dispatch_waiters_pkey" TO "dispatch_waiter_pkey";
--> statement-breakpoint
ALTER SEQUENCE "agents"."dispatch_waiters_place_seq" RENAME TO "dispatch_waiter_place_seq";
--> statement-breakpoint
CREATE VIEW "public"."dispatch_waiters" AS SELECT * FROM "agents"."dispatch_waiter";
--> statement-breakpoint
ALTER TABLE "public"."conversation_usage" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."conversation_usage" RENAME CONSTRAINT "conversation_usage_conversation_id_conversations_id_fkey" TO "conversation_usage_conversation_id_conversation_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."conversation_usage" AS SELECT * FROM "agents"."conversation_usage";
--> statement-breakpoint
ALTER TABLE "public"."conversation_usage_models" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."conversation_usage_models" AS SELECT * FROM "agents"."conversation_usage_models";
--> statement-breakpoint
ALTER TABLE "public"."agent_environment_variable" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."agent_environment_variable" AS SELECT * FROM "agents"."agent_environment_variable";
--> statement-breakpoint
ALTER TABLE "public"."agent_milestone" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."agent_milestone" AS SELECT * FROM "agents"."agent_milestone";
--> statement-breakpoint
ALTER TABLE "public"."agent_recording_session" SET SCHEMA "agents";
--> statement-breakpoint
ALTER TABLE "agents"."agent_recording_session" RENAME CONSTRAINT "agent_recording_session_conversation_id_conversations_id_fkey" TO "agent_recording_session_conversation_id_conversation_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_recording_session" AS SELECT * FROM "agents"."agent_recording_session";
--> statement-breakpoint
ALTER TABLE "public"."agent_viewer" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."agent_viewer" AS SELECT * FROM "agents"."agent_viewer";
--> statement-breakpoint
ALTER TABLE "public"."chief_of_staff_round" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."chief_of_staff_round" AS SELECT * FROM "agents"."chief_of_staff_round";
--> statement-breakpoint
ALTER TABLE "public"."manager_member" SET SCHEMA "agents";
--> statement-breakpoint
CREATE VIEW "public"."manager_member" AS SELECT * FROM "agents"."manager_member";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."home_workspace_of"(p_user_id text, p_except text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
  SELECT m.organization_id
  FROM "iam"."member" m
  LEFT JOIN "iam"."personal_workspace" pw ON pw.organization_id = m.organization_id
  WHERE m.user_id = p_user_id AND (p_except IS NULL OR m.organization_id <> p_except)
  ORDER BY
    (SELECT max(a.created_at) FROM "agents"."agent" a WHERE a.organization_id = m.organization_id AND a.user_id = m.user_id) DESC NULLS LAST,
    (pw.organization_id IS NOT NULL) ASC,
    m.created_at ASC
  LIMIT 1
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."manager_member_left"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "agents"."manager_member" WHERE "agent_id" = OLD."agent_id") THEN
		DELETE FROM "agents"."agent_environment_variable" WHERE "agent_id" = OLD."agent_id";
	END IF;
	IF OLD."role" = 'owner' THEN
		UPDATE "agents"."agent" SET "allowed_servers" = NULL WHERE "id" = OLD."agent_id" AND "allowed_servers" IS NOT NULL;
	END IF;
	RETURN NULL;
END
$function$;
