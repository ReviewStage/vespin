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
			LOCK TABLE "public"."task", "public"."task_block", "public"."task_follower", "public"."task_number_counter", "public"."task_number_forward", "public"."task_stall", "public"."task_page_version", "public"."description_revision", "public"."task_section", "public"."task_section_entry", "public"."agent_section_entry", "public"."memory", "public"."memory_recall", "public"."automation", "public"."automation_run", "public"."origin", "public"."origin_link", "public"."workspace_environment_variable", "public"."workspace_repository_run_action", "public"."workspace_install_script", "public"."workspace_sandbox_size", "public"."workspace_sandbox_provider", "public"."agent_pin", "public"."task_pin", "public"."repository_pin", "public"."workspace_drive_repository", "public"."workspace_token_repository", "public"."workspace_unchecked_app_repository", "public"."workspace_repository_setup" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."task" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."task" RENAME CONSTRAINT "plan_organization_id_organization_id_fkey" TO "task_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."task" RENAME CONSTRAINT "plan_pkey" TO "task_pkey";
--> statement-breakpoint
CREATE VIEW "public"."task" AS SELECT * FROM "work"."task";
--> statement-breakpoint
ALTER TABLE "public"."task_block" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."task_block" AS SELECT * FROM "work"."task_block";
--> statement-breakpoint
ALTER TABLE "public"."task_follower" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."task_follower" AS SELECT * FROM "work"."task_follower";
--> statement-breakpoint
ALTER TABLE "public"."task_number_counter" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."task_number_counter" AS SELECT * FROM "work"."task_number_counter";
--> statement-breakpoint
ALTER TABLE "public"."task_number_forward" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."task_number_forward" AS SELECT * FROM "work"."task_number_forward";
--> statement-breakpoint
ALTER TABLE "public"."task_stall" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."task_stall" RENAME TO "stall";
--> statement-breakpoint
ALTER TABLE "work"."stall" RENAME CONSTRAINT "task_stall_task_id_task_id_fkey" TO "stall_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."stall" RENAME CONSTRAINT "task_stall_nudged_agent_id_agent_id_fkey" TO "stall_nudged_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."stall" RENAME CONSTRAINT "task_stall_pkey" TO "stall_pkey";
--> statement-breakpoint
CREATE VIEW "public"."task_stall" AS SELECT * FROM "work"."stall";
--> statement-breakpoint
ALTER TABLE "public"."task_page_version" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."task_page_version" RENAME TO "page_version";
--> statement-breakpoint
ALTER TABLE "work"."page_version" RENAME CONSTRAINT "task_page_version_workspace_id_organization_id_fkey" TO "page_version_workspace_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."page_version" RENAME CONSTRAINT "plan_page_version_plan_id_plan_id_fk" TO "page_version_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."page_version" RENAME CONSTRAINT "plan_page_version_agent_id_agent_id_fkey" TO "page_version_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."page_version" RENAME CONSTRAINT "plan_page_version_pkey" TO "page_version_pkey";
--> statement-breakpoint
CREATE VIEW "public"."task_page_version" AS SELECT * FROM "work"."page_version";
--> statement-breakpoint
ALTER TABLE "public"."description_revision" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."description_revision" RENAME CONSTRAINT "plan_revision_plan_id_plan_id_fk" TO "description_revision_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."description_revision" RENAME CONSTRAINT "plan_revision_user_id_user_id_fkey" TO "description_revision_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."description_revision" RENAME CONSTRAINT "plan_revision_agent_id_agent_id_fkey" TO "description_revision_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."description_revision" RENAME CONSTRAINT "plan_revision_plan_id_seq_pk" TO "description_revision_pkey";
--> statement-breakpoint
CREATE VIEW "public"."description_revision" AS SELECT * FROM "work"."description_revision";
--> statement-breakpoint
ALTER TABLE "public"."task_section" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."task_section" RENAME TO "section";
--> statement-breakpoint
ALTER TABLE "work"."section" RENAME CONSTRAINT "task_section_user_id_user_id_fkey" TO "section_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section" RENAME CONSTRAINT "task_section_organization_id_organization_id_fkey" TO "section_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section" RENAME CONSTRAINT "task_section_pkey" TO "section_pkey";
--> statement-breakpoint
CREATE VIEW "public"."task_section" AS SELECT * FROM "work"."section";
--> statement-breakpoint
ALTER TABLE "public"."task_section_entry" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."task_section_entry" RENAME TO "section_task";
--> statement-breakpoint
ALTER TABLE "work"."section_task" RENAME CONSTRAINT "task_section_entry_user_id_user_id_fkey" TO "section_task_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section_task" RENAME CONSTRAINT "task_section_entry_task_id_task_id_fkey" TO "section_task_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section_task" RENAME CONSTRAINT "task_section_entry_section_id_task_section_id_fkey" TO "section_task_section_id_section_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section_task" RENAME CONSTRAINT "task_section_entry_pkey" TO "section_task_pkey";
--> statement-breakpoint
CREATE VIEW "public"."task_section_entry" AS SELECT * FROM "work"."section_task";
--> statement-breakpoint
ALTER TABLE "public"."agent_section_entry" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."agent_section_entry" RENAME TO "section_agent";
--> statement-breakpoint
ALTER TABLE "work"."section_agent" RENAME CONSTRAINT "agent_section_entry_user_id_user_id_fkey" TO "section_agent_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section_agent" RENAME CONSTRAINT "agent_section_entry_agent_id_agent_id_fkey" TO "section_agent_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section_agent" RENAME CONSTRAINT "agent_section_entry_section_id_task_section_id_fkey" TO "section_agent_section_id_section_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."section_agent" RENAME CONSTRAINT "agent_section_entry_pkey" TO "section_agent_pkey";
--> statement-breakpoint
CREATE VIEW "public"."agent_section_entry" AS SELECT * FROM "work"."section_agent";
--> statement-breakpoint
ALTER TABLE "public"."memory" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."memory" AS SELECT * FROM "work"."memory";
--> statement-breakpoint
ALTER TABLE "public"."memory_recall" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."memory_recall" AS SELECT * FROM "work"."memory_recall";
--> statement-breakpoint
ALTER TABLE "public"."automation" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."automation" AS SELECT * FROM "work"."automation";
--> statement-breakpoint
ALTER TABLE "public"."automation_run" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."automation_run" AS SELECT * FROM "work"."automation_run";
--> statement-breakpoint
ALTER TABLE "public"."origin" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."origin" AS SELECT * FROM "work"."origin";
--> statement-breakpoint
ALTER TABLE "public"."origin_link" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."origin_link" AS SELECT * FROM "work"."origin_link";
--> statement-breakpoint
ALTER TABLE "public"."workspace_environment_variable" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_environment_variable" AS SELECT * FROM "work"."workspace_environment_variable";
--> statement-breakpoint
ALTER TABLE "public"."workspace_repository_run_action" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."workspace_repository_run_action" RENAME TO "run_action";
--> statement-breakpoint
ALTER TABLE "work"."run_action" RENAME CONSTRAINT "workspace_repository_run_action_P0faN6yIRwp7_fkey" TO "run_action_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."run_action" RENAME CONSTRAINT "workspace_repository_run_action_pkey" TO "run_action_pkey";
--> statement-breakpoint
CREATE VIEW "public"."workspace_repository_run_action" AS SELECT * FROM "work"."run_action";
--> statement-breakpoint
ALTER TABLE "public"."workspace_install_script" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_install_script" AS SELECT * FROM "work"."workspace_install_script";
--> statement-breakpoint
ALTER TABLE "public"."workspace_sandbox_size" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_sandbox_size" AS SELECT * FROM "work"."workspace_sandbox_size";
--> statement-breakpoint
ALTER TABLE "public"."workspace_sandbox_provider" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_sandbox_provider" AS SELECT * FROM "work"."workspace_sandbox_provider";
--> statement-breakpoint
ALTER TABLE "public"."agent_pin" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."agent_pin" AS SELECT * FROM "work"."agent_pin";
--> statement-breakpoint
ALTER TABLE "public"."task_pin" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."task_pin" RENAME CONSTRAINT "plan_pin_user_id_user_id_fkey" TO "task_pin_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."task_pin" RENAME CONSTRAINT "plan_pin_plan_id_plan_id_fkey" TO "task_pin_task_id_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."task_pin" RENAME CONSTRAINT "plan_pin_pkey" TO "task_pin_pkey";
--> statement-breakpoint
CREATE VIEW "public"."task_pin" AS SELECT * FROM "work"."task_pin";
--> statement-breakpoint
ALTER TABLE "public"."repository_pin" SET SCHEMA "work";
--> statement-breakpoint
ALTER TABLE "work"."repository_pin" RENAME CONSTRAINT "repository_pin_user_id_user_id_fk" TO "repository_pin_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "work"."repository_pin" RENAME CONSTRAINT "repository_pin_user_id_repository_pk" TO "repository_pin_pkey";
--> statement-breakpoint
CREATE VIEW "public"."repository_pin" AS SELECT * FROM "work"."repository_pin";
--> statement-breakpoint
ALTER TABLE "public"."workspace_drive_repository" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_drive_repository" AS SELECT * FROM "work"."workspace_drive_repository";
--> statement-breakpoint
ALTER TABLE "public"."workspace_token_repository" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_token_repository" AS SELECT * FROM "work"."workspace_token_repository";
--> statement-breakpoint
ALTER TABLE "public"."workspace_unchecked_app_repository" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_unchecked_app_repository" AS SELECT * FROM "work"."workspace_unchecked_app_repository";
--> statement-breakpoint
ALTER TABLE "public"."workspace_repository_setup" SET SCHEMA "work";
--> statement-breakpoint
CREATE VIEW "public"."workspace_repository_setup" AS SELECT * FROM "work"."workspace_repository_setup";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."agent_private_work_deleted"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	DELETE FROM "work"."page_version" WHERE "agent_id" = OLD."id" AND "task_id" IS NULL;
	DELETE FROM "work"."automation" WHERE "target_agent_id" = OLD."id" AND "id" IS DISTINCT FROM OLD."automation_id";
	RETURN OLD;
END
$function$;
