CREATE INDEX "agent_repository_id" ON "agent" ("repository_id");--> statement-breakpoint
CREATE INDEX "agent_milestone_repository_id" ON "agent_milestone" ("repository_id");--> statement-breakpoint
CREATE INDEX "agent_pull_request_repository_id" ON "agent_pull_request" ("repository_id");--> statement-breakpoint
CREATE INDEX "agent_repository_repository_id" ON "agent_repository" ("repository_id");--> statement-breakpoint
CREATE INDEX "github_mention_agent_repository_id" ON "github_mention_agent" ("repository_id");--> statement-breakpoint
CREATE INDEX "github_repository_read_repository_id" ON "github_repository_read" ("repository_id");--> statement-breakpoint
CREATE INDEX "host_workspace_seed_failure_repository_id" ON "host_workspace_seed_failure" ("repository_id");--> statement-breakpoint
CREATE INDEX "origin_link_repository_id" ON "origin_link" ("repository_id");--> statement-breakpoint
CREATE INDEX "pull_request_chapters_repository_id" ON "pull_request_chapters" ("repository_id");--> statement-breakpoint
CREATE INDEX "red_pull_request_notice_repository_id" ON "red_pull_request_notice" ("repository_id");--> statement-breakpoint
CREATE INDEX "repository_pin_repository_id" ON "repository_pin" ("repository_id");--> statement-breakpoint
CREATE INDEX "task_repository_id" ON "task" ("repository_id");--> statement-breakpoint
CREATE INDEX "workspace_drive_repository_repository_id" ON "workspace_drive_repository" ("repository_id");--> statement-breakpoint
CREATE INDEX "workspace_sandbox_script_run_repository_id" ON "workspace_sandbox_script_run" ("repository_id");--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "agent_milestone" ADD CONSTRAINT "agent_milestone_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "agent_pull_request" ADD CONSTRAINT "agent_pull_request_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "agent_repository" ADD CONSTRAINT "agent_repository_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "github_mention_agent" ADD CONSTRAINT "github_mention_agent_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "github_repository_read" ADD CONSTRAINT "github_repository_read_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "host_workspace_seed_failure" ADD CONSTRAINT "host_workspace_seed_failure_MG2XhsubjUtT_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "pull_request_chapters" ADD CONSTRAINT "pull_request_chapters_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "red_pull_request_notice" ADD CONSTRAINT "red_pull_request_notice_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "repository_pin" ADD CONSTRAINT "repository_pin_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_repository_id_github_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "workspace_drive_repository" ADD CONSTRAINT "workspace_drive_repository_FbeZEeCRdqFf_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;--> statement-breakpoint
ALTER TABLE "workspace_sandbox_script_run" ADD CONSTRAINT "workspace_sandbox_script_run_Kesc670KqetF_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT NOT VALID;
