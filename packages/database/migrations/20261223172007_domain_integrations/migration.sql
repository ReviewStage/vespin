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
			LOCK TABLE "public"."github_installation", "public"."github_personal_token", "public"."github_repository", "public"."github_repository_read", "public"."github_pull_request_move", "public"."github_mention_agent", "public"."github_rate_hold", "public"."pull_request_chapters", "public"."integration_installation", "public"."integration_connection", "public"."custom_mcp_server", "public"."installed_skill", "public"."installed_skill_file", "public"."account_provider_key", "public"."slack_installation", "public"."slack_member", "public"."slack_agent_thread", "public"."slack_channel_repository", "public"."slack_manager_app", "public"."slack_config_token", "public"."slack_chat_message", "public"."slack_heard_message", "public"."github_connect_intent", "public"."github_install_intent", "public"."integration_install_intent", "public"."account_chatgpt_device_login", "public"."account_gemini_plan_login", "public"."github_approval_request" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."github_installation" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_installation" AS SELECT * FROM "integrations"."github_installation";
--> statement-breakpoint
ALTER TABLE "public"."github_personal_token" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_personal_token" AS SELECT * FROM "integrations"."github_personal_token";
--> statement-breakpoint
ALTER TABLE "public"."github_repository" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_repository" AS SELECT * FROM "integrations"."github_repository";
--> statement-breakpoint
ALTER TABLE "public"."github_repository_read" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_repository_read" AS SELECT * FROM "integrations"."github_repository_read";
--> statement-breakpoint
ALTER TABLE "public"."github_pull_request_move" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_pull_request_move" AS SELECT * FROM "integrations"."github_pull_request_move";
--> statement-breakpoint
ALTER TABLE "public"."github_mention_agent" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_mention_agent" AS SELECT * FROM "integrations"."github_mention_agent";
--> statement-breakpoint
ALTER TABLE "public"."github_rate_hold" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_rate_hold" AS SELECT * FROM "integrations"."github_rate_hold";
--> statement-breakpoint
ALTER TABLE "public"."pull_request_chapters" SET SCHEMA "integrations";
--> statement-breakpoint
ALTER TABLE "integrations"."pull_request_chapters" RENAME TO "pull_request_chapter";
--> statement-breakpoint
ALTER TABLE "integrations"."pull_request_chapter" RENAME CONSTRAINT "pull_request_chapters_organization_id_organization_id_fkey" TO "pull_request_chapter_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "integrations"."pull_request_chapter" RENAME CONSTRAINT "pull_request_chapters_requested_by_user_id_fkey" TO "pull_request_chapter_requested_by_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "integrations"."pull_request_chapter" RENAME CONSTRAINT "pull_request_chapters_pkey" TO "pull_request_chapter_pkey";
--> statement-breakpoint
CREATE VIEW "public"."pull_request_chapters" AS SELECT * FROM "integrations"."pull_request_chapter";
--> statement-breakpoint
ALTER TABLE "public"."integration_installation" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."integration_installation" AS SELECT * FROM "integrations"."integration_installation";
--> statement-breakpoint
ALTER TABLE "public"."integration_connection" SET SCHEMA "integrations";
--> statement-breakpoint
ALTER TABLE "integrations"."integration_connection" RENAME CONSTRAINT "integration_connection_user_id_user_id_fk" TO "integration_connection_user_id_user_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."integration_connection" AS SELECT * FROM "integrations"."integration_connection";
--> statement-breakpoint
ALTER TABLE "public"."custom_mcp_server" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."custom_mcp_server" AS SELECT * FROM "integrations"."custom_mcp_server";
--> statement-breakpoint
ALTER TABLE "public"."installed_skill" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."installed_skill" AS SELECT * FROM "integrations"."installed_skill";
--> statement-breakpoint
ALTER TABLE "public"."installed_skill_file" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."installed_skill_file" AS SELECT * FROM "integrations"."installed_skill_file";
--> statement-breakpoint
ALTER TABLE "public"."account_provider_key" SET SCHEMA "integrations";
--> statement-breakpoint
ALTER TABLE "integrations"."account_provider_key" RENAME TO "provider_key";
--> statement-breakpoint
ALTER TABLE "integrations"."provider_key" RENAME CONSTRAINT "account_provider_key_user_id_user_id_fk" TO "provider_key_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "integrations"."provider_key" RENAME CONSTRAINT "account_provider_key_pkey" TO "provider_key_pkey";
--> statement-breakpoint
CREATE VIEW "public"."account_provider_key" AS SELECT * FROM "integrations"."provider_key";
--> statement-breakpoint
ALTER TABLE "public"."slack_installation" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_installation" AS SELECT * FROM "integrations"."slack_installation";
--> statement-breakpoint
ALTER TABLE "public"."slack_member" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_member" AS SELECT * FROM "integrations"."slack_member";
--> statement-breakpoint
ALTER TABLE "public"."slack_agent_thread" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_agent_thread" AS SELECT * FROM "integrations"."slack_agent_thread";
--> statement-breakpoint
ALTER TABLE "public"."slack_channel_repository" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_channel_repository" AS SELECT * FROM "integrations"."slack_channel_repository";
--> statement-breakpoint
ALTER TABLE "public"."slack_manager_app" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_manager_app" AS SELECT * FROM "integrations"."slack_manager_app";
--> statement-breakpoint
ALTER TABLE "public"."slack_config_token" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_config_token" AS SELECT * FROM "integrations"."slack_config_token";
--> statement-breakpoint
ALTER TABLE "public"."slack_chat_message" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_chat_message" AS SELECT * FROM "integrations"."slack_chat_message";
--> statement-breakpoint
ALTER TABLE "public"."slack_heard_message" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."slack_heard_message" AS SELECT * FROM "integrations"."slack_heard_message";
--> statement-breakpoint
ALTER TABLE "public"."github_connect_intent" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_connect_intent" AS SELECT * FROM "integrations"."github_connect_intent";
--> statement-breakpoint
ALTER TABLE "public"."github_install_intent" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_install_intent" AS SELECT * FROM "integrations"."github_install_intent";
--> statement-breakpoint
ALTER TABLE "public"."integration_install_intent" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."integration_install_intent" AS SELECT * FROM "integrations"."integration_install_intent";
--> statement-breakpoint
ALTER TABLE "public"."account_chatgpt_device_login" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."account_chatgpt_device_login" AS SELECT * FROM "integrations"."account_chatgpt_device_login";
--> statement-breakpoint
ALTER TABLE "public"."account_gemini_plan_login" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."account_gemini_plan_login" AS SELECT * FROM "integrations"."account_gemini_plan_login";
--> statement-breakpoint
ALTER TABLE "public"."github_approval_request" SET SCHEMA "integrations";
--> statement-breakpoint
CREATE VIEW "public"."github_approval_request" AS SELECT * FROM "integrations"."github_approval_request";
