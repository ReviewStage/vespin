-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "account_allowed_command_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_allowed_command_agent_id" ON "account_allowed_command" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "account_chatgpt_device_login_organization_id_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_chatgpt_device_login_organization_id_user_id" ON "account_chatgpt_device_login" ("organization_id","user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "account_chatgpt_device_login_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_chatgpt_device_login_user_id" ON "account_chatgpt_device_login" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "account_gemini_plan_login_organization_id_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_gemini_plan_login_organization_id_user_id" ON "account_gemini_plan_login" ("organization_id","user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "account_provider_key_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_provider_key_user_id" ON "account_provider_key" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "account_sound_choice_user_id_sound_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_sound_choice_user_id_sound_id" ON "account_sound_choice" ("user_id","sound_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_automation_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_automation_id" ON "agent" ("automation_id") WHERE "automation_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_device_id" ON "agent" ("device_id") WHERE "device_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_serves_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_serves_user_id" ON "agent" ("serves_user_id") WHERE "serves_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_started_by_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_started_by_agent_id" ON "agent" ("started_by_agent_id") WHERE "started_by_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_subscription_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_subscription_id" ON "agent" ("subscription_id") WHERE "subscription_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_target_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_target_device_id" ON "agent" ("target_device_id") WHERE "target_device_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_approval_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_approval_agent_id" ON "agent_approval" ("agent_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_approval_decided_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_approval_decided_by_user_id" ON "agent_approval" ("decided_by_user_id") WHERE "decided_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_approval_turn_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_approval_turn_id" ON "agent_approval" ("turn_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_browser_tab_driver_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_browser_tab_driver_user_id" ON "agent_browser_tab" ("driver_user_id") WHERE "driver_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_browser_tab_opened_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_browser_tab_opened_by_user_id" ON "agent_browser_tab" ("opened_by_user_id") WHERE "opened_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_desktop_driver_driver_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_desktop_driver_driver_user_id" ON "agent_desktop_driver" ("driver_user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_environment_variable_created_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_environment_variable_created_by" ON "agent_environment_variable" ("created_by") WHERE "created_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_environment_variable_updated_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_environment_variable_updated_by" ON "agent_environment_variable" ("updated_by") WHERE "updated_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "queued_message_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "queued_message_user_id" ON "queued_message" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "attachment_organization_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "attachment_organization_id" ON "attachment" ("organization_id") WHERE "organization_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "attachment_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "attachment_user_id" ON "attachment" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "description_comment_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "description_comment_agent_id" ON "description_comment" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "description_comment_asked_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "description_comment_asked_agent_id" ON "description_comment" ("asked_agent_id") WHERE "asked_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "description_comment_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "description_comment_user_id" ON "description_comment" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "invitation_inviter_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "invitation_inviter_id" ON "invitation" ("inviter_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "automation_private_manager_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "automation_private_manager_id" ON "automation" ("private_manager_id") WHERE "private_manager_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "automation_target_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "automation_target_agent_id" ON "automation" ("target_agent_id") WHERE "target_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "automation_run_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "automation_run_agent_id" ON "automation_run" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "automation_run_claimed_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "automation_run_claimed_agent_id" ON "automation_run" ("claimed_agent_id") WHERE "claimed_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "automation_run_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "automation_run_user_id" ON "automation_run" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "custom_mcp_server_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "custom_mcp_server_user_id" ON "custom_mcp_server" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "description_revision_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "description_revision_agent_id" ON "description_revision" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "description_revision_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "description_revision_user_id" ON "description_revision" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_agent_line_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "device_agent_line_device_id" ON "device_agent_line" ("device_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_agent_request_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "device_agent_request_agent_id" ON "device_agent_request" ("agent_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_agent_request_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "device_agent_request_device_id" ON "device_agent_request" ("device_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "sandbox_request_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "sandbox_request_device_id" ON "sandbox_request" ("device_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_login_limit_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "device_login_limit_user_id" ON "device_login_limit" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "admin_favorite_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "admin_favorite_user_id" ON "admin_favorite" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "github_approval_request_requested_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "github_approval_request_requested_by_user_id" ON "github_approval_request" ("requested_by_user_id") WHERE "requested_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "github_install_intent_organization_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "github_install_intent_organization_id" ON "github_install_intent" ("organization_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "github_install_intent_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "github_install_intent_user_id" ON "github_install_intent" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "held_push_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "held_push_agent_id" ON "held_push" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "held_push_inbox_item_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "held_push_inbox_item_id" ON "held_push" ("inbox_item_id") WHERE "inbox_item_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "held_push_later_item_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "held_push_later_item_id" ON "held_push" ("later_item_id") WHERE "later_item_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "host_pairing_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "host_pairing_user_id" ON "host_pairing" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "host_workspace_seed_failure_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "host_workspace_seed_failure_device_id" ON "host_workspace_seed_failure" ("device_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "host_workspace_seed_failure_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "host_workspace_seed_failure_user_id" ON "host_workspace_seed_failure" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_item_addressee_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_item_addressee_id" ON "inbox_item" ("addressee_id") WHERE "addressee_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_item_answered_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_item_answered_by" ON "inbox_item" ("answered_by") WHERE "answered_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_item_closed_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_item_closed_by" ON "inbox_item" ("closed_by") WHERE "closed_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_item_open_ask_message_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_item_open_ask_message_id" ON "inbox_item" ("open_ask_message_id") WHERE "open_ask_message_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_item_read_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_item_read_user_id" ON "inbox_item_read" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_message_addressee_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_message_addressee_id" ON "inbox_message" ("addressee_id") WHERE "addressee_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_message_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_message_user_id" ON "inbox_message" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "inbox_ranking_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_ranking_agent_id" ON "inbox_ranking" ("agent_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "installed_skill_installed_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "installed_skill_installed_by_user_id" ON "installed_skill" ("installed_by_user_id") WHERE "installed_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "installed_skill_organization_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "installed_skill_organization_id" ON "installed_skill" ("organization_id") WHERE "organization_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "installed_skill_owner_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "installed_skill_owner_user_id" ON "installed_skill" ("owner_user_id") WHERE "owner_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "integration_install_intent_organization_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "integration_install_intent_organization_id" ON "integration_install_intent" ("organization_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "integration_install_intent_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "integration_install_intent_user_id" ON "integration_install_intent" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "integration_installation_linked_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "integration_installation_linked_by_user_id" ON "integration_installation" ("linked_by_user_id") WHERE "linked_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "machine_command_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "machine_command_agent_id" ON "machine_command" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "machine_command_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "machine_command_device_id" ON "machine_command" ("device_id") WHERE "device_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "machine_command_ask_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "machine_command_ask_agent_id" ON "machine_command_ask" ("agent_id") WHERE "agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "machine_command_ask_device_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "machine_command_ask_device_id" ON "machine_command_ask" ("device_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "manager_member_added_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "manager_member_added_by" ON "manager_member" ("added_by") WHERE "added_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "memory_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "memory_user_id" ON "memory" ("user_id") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "native_call_key_conversation_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "native_call_key_conversation_id" ON "native_call_key" ("conversation_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "pull_request_chapters_requested_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "pull_request_chapters_requested_by" ON "pull_request_chapters" ("requested_by") WHERE "requested_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "red_pull_request_notice_manager_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "red_pull_request_notice_manager_agent_id" ON "red_pull_request_notice" ("manager_agent_id") WHERE "manager_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "reply_button_pressed_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "reply_button_pressed_by" ON "reply_button" ("pressed_by") WHERE "pressed_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "reply_button_reached_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "reply_button_reached_agent_id" ON "reply_button" ("reached_agent_id") WHERE "reached_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "slack_config_token_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "slack_config_token_user_id" ON "slack_config_token" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "slack_agent_thread_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "slack_agent_thread_user_id" ON "slack_agent_thread" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "slack_heard_message_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "slack_heard_message_user_id" ON "slack_heard_message" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "slack_installation_linked_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "slack_installation_linked_by_user_id" ON "slack_installation" ("linked_by_user_id") WHERE "linked_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "slack_member_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "slack_member_user_id" ON "slack_member" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "slack_manager_app_created_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "slack_manager_app_created_by_user_id" ON "slack_manager_app" ("created_by_user_id") WHERE "created_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_assignee_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_assignee_id" ON "task" ("assignee_id") WHERE "assignee_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_creator_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_creator_agent_id" ON "task" ("creator_agent_id") WHERE "creator_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_manager_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_manager_agent_id" ON "task" ("manager_agent_id") WHERE "manager_agent_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "voice_call_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "voice_call_agent_id" ON "voice_call" ("agent_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "voice_call_caller_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "voice_call_caller_id" ON "voice_call" ("caller_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_environment_variable_created_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_environment_variable_created_by" ON "workspace_environment_variable" ("created_by") WHERE "created_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_environment_variable_updated_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_environment_variable_updated_by" ON "workspace_environment_variable" ("updated_by") WHERE "updated_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_experiment_changed_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_experiment_changed_by" ON "workspace_experiment" ("changed_by") WHERE "changed_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_preference_changed_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_preference_changed_by" ON "workspace_preference" ("changed_by") WHERE "changed_by" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_sandbox_script_run_agent_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_sandbox_script_run_agent_id" ON "workspace_sandbox_script_run" ("agent_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_token_repository_added_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_token_repository_added_by_user_id" ON "workspace_token_repository" ("added_by_user_id") WHERE "added_by_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_unchecked_app_repository_unchecked_by_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_unchecked_app_repository_unchecked_by_user_id" ON "workspace_unchecked_app_repository" ("unchecked_by_user_id") WHERE "unchecked_by_user_id" IS NOT NULL;
