-- vespin:online agent agent_milestone agent_pull_request agent_repository github_mention_agent github_repository_read host_workspace_seed_failure origin_link pull_request_chapters red_pull_request_notice repository_pin task workspace_drive_repository workspace_sandbox_script_run
CREATE INDEX CONCURRENTLY IF NOT EXISTS "agent_repository_id" ON "agent" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "agent_milestone_repository_id" ON "agent_milestone" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "agent_pull_request_repository_id" ON "agent_pull_request" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "agent_repository_repository_id" ON "agent_repository" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "github_mention_agent_repository_id" ON "github_mention_agent" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "github_repository_read_repository_id" ON "github_repository_read" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "host_workspace_seed_failure_repository_id" ON "host_workspace_seed_failure" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "origin_link_repository_id" ON "origin_link" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "pull_request_chapters_repository_id" ON "pull_request_chapters" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "red_pull_request_notice_repository_id" ON "red_pull_request_notice" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "repository_pin_repository_id" ON "repository_pin" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "task_repository_id" ON "task" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "workspace_drive_repository_repository_id" ON "workspace_drive_repository" ("repository_id");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "workspace_sandbox_script_run_repository_id" ON "workspace_sandbox_script_run" ("repository_id");
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent" ADD CONSTRAINT "agent_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent_milestone" ADD CONSTRAINT "agent_milestone_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent_pull_request" ADD CONSTRAINT "agent_pull_request_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent_repository" ADD CONSTRAINT "agent_repository_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "github_mention_agent" ADD CONSTRAINT "github_mention_agent_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "github_repository_read" ADD CONSTRAINT "github_repository_read_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "host_workspace_seed_failure" ADD CONSTRAINT "host_workspace_seed_failure_MG2XhsubjUtT_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "pull_request_chapters" ADD CONSTRAINT "pull_request_chapters_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "red_pull_request_notice" ADD CONSTRAINT "red_pull_request_notice_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "repository_pin" ADD CONSTRAINT "repository_pin_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "task" ADD CONSTRAINT "task_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "workspace_drive_repository" ADD CONSTRAINT "workspace_drive_repository_FbeZEeCRdqFf_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "workspace_sandbox_script_run" ADD CONSTRAINT "workspace_sandbox_script_run_Kesc670KqetF_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
