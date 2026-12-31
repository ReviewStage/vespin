-- Each table is locked for a moment only, but some are the busiest ones, and a foreign key locks the table
-- it references as well. All the locks are taken first, letting go and backing off between attempts, as
-- 20261227223036 does. The keys are left NOT VALID; 20261231034203_repository_id_indexes checks them.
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
			LOCK TABLE "agent", "agent_milestone", "agent_pull_request", "agent_repository", "automation", "github_mention_agent", "github_repository_read", "host_workspace_seed", "host_workspace_seed_failure", "origin_link", "pull_request_chapters", "red_pull_request_notice", "repository_pin", "task", "workspace_drive_repository", "workspace_sandbox_script_run", "github_repository" IN ACCESS EXCLUSIVE MODE;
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
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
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
ALTER TABLE "workspace_sandbox_script_run" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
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
