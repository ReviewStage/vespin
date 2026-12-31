-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "agent_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_repository_id" ON "agent" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_milestone_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_milestone_repository_id" ON "agent_milestone" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_pull_request_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_pull_request_repository_id" ON "agent_pull_request" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_repository_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_repository_repository_id" ON "agent_repository" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "github_mention_agent_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "github_mention_agent_repository_id" ON "github_mention_agent" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "github_repository_read_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "github_repository_read_repository_id" ON "github_repository_read" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "host_workspace_seed_failure_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "host_workspace_seed_failure_repository_id" ON "host_workspace_seed_failure" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "origin_link_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "origin_link_repository_id" ON "origin_link" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "pull_request_chapters_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "pull_request_chapters_repository_id" ON "pull_request_chapters" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "red_pull_request_notice_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "red_pull_request_notice_repository_id" ON "red_pull_request_notice" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "repository_pin_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "repository_pin_repository_id" ON "repository_pin" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_repository_id" ON "task" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_drive_repository_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_drive_repository_repository_id" ON "workspace_drive_repository" ("repository_id");--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "workspace_sandbox_script_run_repository_id";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "workspace_sandbox_script_run_repository_id" ON "workspace_sandbox_script_run" ("repository_id");--> statement-breakpoint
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
