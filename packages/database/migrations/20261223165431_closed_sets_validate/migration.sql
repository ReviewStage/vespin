-- vespin:online turns conversations agent task agent_approval agent_boot agent_browser_tab agent_milestone agent_pull_request agent_queue agent_runner_record agent_sandbox agent_sandbox_beat automation automation_run base_snapshot chief_of_staff_round description_comment description_comment_thread description_revision inbox_message manager_member pull_request_chapters sandbox_namespace_record sandbox_request workspace_repository_run_action workspace_repository_setup workspace_sandbox_script_run device device_agent_line device_agent_request device_login_limit host_pairing host_sandbox machine_command machine_command_ask push_device account_chatgpt_device_login account_gemini_plan_login account_preference account_provider_key account_view_choice custom_mcp_server github_installation github_personal_token integration_connection integration_install_intent integration_installation slack_agent_thread workspace_member_preference
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_origin_known";
--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_status_known";
--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_payer_known";
--> statement-breakpoint
ALTER TABLE "conversations" VALIDATE CONSTRAINT "conversations_kind_known";
--> statement-breakpoint
ALTER TABLE "conversations" VALIDATE CONSTRAINT "conversations_runtime_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_context_window_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_manager_role_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_manager_template_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_author_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_github_access_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_payer_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_visibility_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_kind_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_machine_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_sandbox_provider_known";
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_permission_mode_known";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_mode_known";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_status_known";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_priority_known";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_visibility_known";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_creator_actor_known";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_github_access_known";
--> statement-breakpoint
ALTER TABLE "agent_approval" VALIDATE CONSTRAINT "agent_approval_status_known";
--> statement-breakpoint
ALTER TABLE "agent_approval" VALIDATE CONSTRAINT "agent_approval_settled_by_known";
--> statement-breakpoint
ALTER TABLE "agent_boot" VALIDATE CONSTRAINT "agent_boot_phase_known";
--> statement-breakpoint
ALTER TABLE "agent_boot" VALIDATE CONSTRAINT "agent_boot_failure_known";
--> statement-breakpoint
ALTER TABLE "agent_boot" VALIDATE CONSTRAINT "agent_boot_step_known";
--> statement-breakpoint
ALTER TABLE "agent_browser_tab" VALIDATE CONSTRAINT "agent_browser_tab_opened_by_known";
--> statement-breakpoint
ALTER TABLE "agent_browser_tab" VALIDATE CONSTRAINT "agent_browser_tab_cursor_kind_known";
--> statement-breakpoint
ALTER TABLE "agent_milestone" VALIDATE CONSTRAINT "agent_milestone_kind_known";
--> statement-breakpoint
ALTER TABLE "agent_milestone" VALIDATE CONSTRAINT "agent_milestone_review_known";
--> statement-breakpoint
ALTER TABLE "agent_pull_request" VALIDATE CONSTRAINT "agent_pull_request_state_known";
--> statement-breakpoint
ALTER TABLE "agent_queue" VALIDATE CONSTRAINT "agent_queue_paused_because_known";
--> statement-breakpoint
ALTER TABLE "agent_runner_record" VALIDATE CONSTRAINT "agent_runner_record_permission_mode_known";
--> statement-breakpoint
ALTER TABLE "agent_sandbox" VALIDATE CONSTRAINT "agent_sandbox_state_known";
--> statement-breakpoint
ALTER TABLE "agent_sandbox_beat" VALIDATE CONSTRAINT "agent_sandbox_beat_kind_known";
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_scope_known";
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_paused_for_known";
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_trigger_kind_known";
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_target_kind_known";
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_runs_on_machine_known";
--> statement-breakpoint
ALTER TABLE "automation_run" VALIDATE CONSTRAINT "automation_run_status_known";
--> statement-breakpoint
ALTER TABLE "automation_run" VALIDATE CONSTRAINT "automation_run_reason_known";
--> statement-breakpoint
ALTER TABLE "base_snapshot" VALIDATE CONSTRAINT "base_snapshot_state_known";
--> statement-breakpoint
ALTER TABLE "chief_of_staff_round" VALIDATE CONSTRAINT "chief_of_staff_round_mode_known";
--> statement-breakpoint
ALTER TABLE "description_comment" VALIDATE CONSTRAINT "description_comment_kind_known";
--> statement-breakpoint
ALTER TABLE "description_comment" VALIDATE CONSTRAINT "description_comment_actor_known";
--> statement-breakpoint
ALTER TABLE "description_comment" VALIDATE CONSTRAINT "description_comment_asked_actor_known";
--> statement-breakpoint
ALTER TABLE "description_comment_thread" VALIDATE CONSTRAINT "description_comment_thread_scope_known";
--> statement-breakpoint
ALTER TABLE "description_comment_thread" VALIDATE CONSTRAINT "description_comment_thread_status_known";
--> statement-breakpoint
ALTER TABLE "description_revision" VALIDATE CONSTRAINT "description_revision_actor_known";
--> statement-breakpoint
ALTER TABLE "inbox_message" VALIDATE CONSTRAINT "inbox_message_author_known";
--> statement-breakpoint
ALTER TABLE "inbox_message" VALIDATE CONSTRAINT "inbox_message_intent_known";
--> statement-breakpoint
ALTER TABLE "manager_member" VALIDATE CONSTRAINT "manager_member_role_known";
--> statement-breakpoint
ALTER TABLE "pull_request_chapters" VALIDATE CONSTRAINT "pull_request_chapters_status_known";
--> statement-breakpoint
ALTER TABLE "pull_request_chapters" VALIDATE CONSTRAINT "pull_request_chapters_failure_kind_known";
--> statement-breakpoint
ALTER TABLE "sandbox_namespace_record" VALIDATE CONSTRAINT "sandbox_namespace_record_kind_known";
--> statement-breakpoint
ALTER TABLE "sandbox_request" VALIDATE CONSTRAINT "sandbox_request_kind_known";
--> statement-breakpoint
ALTER TABLE "workspace_repository_run_action" VALIDATE CONSTRAINT "workspace_repository_run_action_available_in_known";
--> statement-breakpoint
ALTER TABLE "workspace_repository_setup" VALIDATE CONSTRAINT "workspace_repository_setup_kind_known";
--> statement-breakpoint
ALTER TABLE "workspace_sandbox_script_run" VALIDATE CONSTRAINT "workspace_sandbox_script_run_script_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_platform_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_arch_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_capabilities_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_setup_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_vms_unavailable_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_update_phase_known";
--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_command_mode_known";
--> statement-breakpoint
ALTER TABLE "device_agent_line" VALIDATE CONSTRAINT "device_agent_line_kind_known";
--> statement-breakpoint
ALTER TABLE "device_agent_line" VALIDATE CONSTRAINT "device_agent_line_launch_step_known";
--> statement-breakpoint
ALTER TABLE "device_agent_request" VALIDATE CONSTRAINT "device_agent_request_kind_known";
--> statement-breakpoint
ALTER TABLE "device_login_limit" VALIDATE CONSTRAINT "device_login_limit_runtime_known";
--> statement-breakpoint
ALTER TABLE "host_pairing" VALIDATE CONSTRAINT "host_pairing_platform_known";
--> statement-breakpoint
ALTER TABLE "host_pairing" VALIDATE CONSTRAINT "host_pairing_arch_known";
--> statement-breakpoint
ALTER TABLE "host_pairing" VALIDATE CONSTRAINT "host_pairing_status_known";
--> statement-breakpoint
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_kind_known";
--> statement-breakpoint
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_arch_known";
--> statement-breakpoint
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_desired_state_known";
--> statement-breakpoint
ALTER TABLE "machine_command" VALIDATE CONSTRAINT "machine_command_kind_known";
--> statement-breakpoint
ALTER TABLE "machine_command_ask" VALIDATE CONSTRAINT "machine_command_ask_decision_known";
--> statement-breakpoint
ALTER TABLE "push_device" VALIDATE CONSTRAINT "push_device_environment_known";
--> statement-breakpoint
ALTER TABLE "push_device" VALIDATE CONSTRAINT "push_device_notify_known";
--> statement-breakpoint
ALTER TABLE "account_chatgpt_device_login" VALIDATE CONSTRAINT "account_chatgpt_device_login_outcome_known";
--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login" VALIDATE CONSTRAINT "account_gemini_plan_login_outcome_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_link_open_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_pull_request_open_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_agent_enter_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_commit_author_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_agent_permission_mode_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_working_style_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_sound_when_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_completion_sound_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_ask_sound_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_voice_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_diff_layout_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_diff_indicators_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_inline_diff_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_agent_context_window_known";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_runs_on_machine_known";
--> statement-breakpoint
ALTER TABLE "account_provider_key" VALIDATE CONSTRAINT "account_provider_key_provider_known";
--> statement-breakpoint
ALTER TABLE "account_provider_key" VALIDATE CONSTRAINT "account_provider_key_kind_known";
--> statement-breakpoint
ALTER TABLE "account_provider_key" VALIDATE CONSTRAINT "account_provider_key_status_known";
--> statement-breakpoint
ALTER TABLE "account_provider_key" VALIDATE CONSTRAINT "account_provider_key_fast_access_known";
--> statement-breakpoint
ALTER TABLE "account_view_choice" VALIDATE CONSTRAINT "account_view_choice_key_known";
--> statement-breakpoint
ALTER TABLE "custom_mcp_server" VALIDATE CONSTRAINT "custom_mcp_server_auth_known";
--> statement-breakpoint
ALTER TABLE "custom_mcp_server" VALIDATE CONSTRAINT "custom_mcp_server_status_known";
--> statement-breakpoint
ALTER TABLE "github_installation" VALIDATE CONSTRAINT "github_installation_account_type_known";
--> statement-breakpoint
ALTER TABLE "github_installation" VALIDATE CONSTRAINT "github_installation_status_known";
--> statement-breakpoint
ALTER TABLE "github_personal_token" VALIDATE CONSTRAINT "github_personal_token_status_known";
--> statement-breakpoint
ALTER TABLE "integration_connection" VALIDATE CONSTRAINT "integration_connection_provider_known";
--> statement-breakpoint
ALTER TABLE "integration_connection" VALIDATE CONSTRAINT "integration_connection_status_known";
--> statement-breakpoint
ALTER TABLE "integration_install_intent" VALIDATE CONSTRAINT "integration_install_intent_provider_known";
--> statement-breakpoint
ALTER TABLE "integration_installation" VALIDATE CONSTRAINT "integration_installation_provider_known";
--> statement-breakpoint
ALTER TABLE "integration_installation" VALIDATE CONSTRAINT "integration_installation_status_known";
--> statement-breakpoint
ALTER TABLE "slack_agent_thread" VALIDATE CONSTRAINT "slack_agent_thread_origin_known";
--> statement-breakpoint
ALTER TABLE "workspace_member_preference" VALIDATE CONSTRAINT "workspace_member_preference_agent_context_window_known";
--> statement-breakpoint
ALTER TABLE "workspace_member_preference" VALIDATE CONSTRAINT "workspace_member_preference_agent_permission_mode_known";
--> statement-breakpoint
ALTER TABLE "workspace_member_preference" VALIDATE CONSTRAINT "workspace_member_preference_working_style_known";
--> statement-breakpoint
ALTER TABLE "workspace_member_preference" VALIDATE CONSTRAINT "workspace_member_preference_voice_known";
