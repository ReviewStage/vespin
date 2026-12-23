-- A validation takes SHARE UPDATE EXCLUSIVE, so reads and writes go on while it scans. Production held no
-- orphan under any of the three on 2026-12-23, and a NOT VALID key already refuses new ones.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_turn_id_turns_id_fkey";
