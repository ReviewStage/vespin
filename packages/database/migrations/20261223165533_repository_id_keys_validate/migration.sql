-- vespin:online agent agent_milestone agent_pull_request agent_repository github_mention_agent github_repository_read host_workspace_seed_failure origin_link pull_request_chapters red_pull_request_notice repository_pin task workspace_drive_repository workspace_sandbox_script_run
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "agent_milestone" VALIDATE CONSTRAINT "agent_milestone_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "agent_pull_request" VALIDATE CONSTRAINT "agent_pull_request_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "agent_repository" VALIDATE CONSTRAINT "agent_repository_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "github_mention_agent" VALIDATE CONSTRAINT "github_mention_agent_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "github_repository_read" VALIDATE CONSTRAINT "github_repository_read_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "host_workspace_seed_failure" VALIDATE CONSTRAINT "host_workspace_seed_failure_MG2XhsubjUtT_fkey";--> statement-breakpoint
ALTER TABLE "origin_link" VALIDATE CONSTRAINT "origin_link_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "pull_request_chapters" VALIDATE CONSTRAINT "pull_request_chapters_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "red_pull_request_notice" VALIDATE CONSTRAINT "red_pull_request_notice_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "repository_pin" VALIDATE CONSTRAINT "repository_pin_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_repository_id_github_repository_id_fkey";--> statement-breakpoint
ALTER TABLE "workspace_drive_repository" VALIDATE CONSTRAINT "workspace_drive_repository_FbeZEeCRdqFf_fkey";--> statement-breakpoint
ALTER TABLE "workspace_sandbox_script_run" VALIDATE CONSTRAINT "workspace_sandbox_script_run_Kesc670KqetF_fkey";
