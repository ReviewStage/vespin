-- A validation takes SHARE UPDATE EXCLUSIVE, so reads and writes go on while it scans. The CASCADE keys these
-- replace were valid, so no row can fail.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "automation_run" VALIDATE CONSTRAINT "automation_run_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "conversations" VALIDATE CONSTRAINT "conversations_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_user_id_user_id_fkey";
