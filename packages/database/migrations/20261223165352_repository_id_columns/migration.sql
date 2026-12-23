ALTER TABLE "agent" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "agent_milestone" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "agent_pull_request" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "agent_repository" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "automation" ADD COLUMN "repository_ids" bigint[];--> statement-breakpoint
ALTER TABLE "github_mention_agent" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "github_repository_read" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "host_workspace_seed_failure" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "host_workspace_seed" ADD COLUMN "repository_ids" bigint[];--> statement-breakpoint
ALTER TABLE "origin_link" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "pull_request_chapters" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "red_pull_request_notice" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "repository_pin" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "workspace_drive_repository" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "workspace_sandbox_script_run" ADD COLUMN "repository_id" bigint;
