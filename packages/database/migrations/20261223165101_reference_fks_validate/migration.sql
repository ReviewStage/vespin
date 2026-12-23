-- The keys already hold for every new write, so what is left is rows whose parent was deleted before them.
-- Each gets what its key's ON DELETE would have done.
DELETE FROM "memory_recall" WHERE "message_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "messages" WHERE "messages"."id" = "memory_recall"."message_id");
--> statement-breakpoint
UPDATE "memory" SET "message_id" = NULL WHERE "message_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "messages" WHERE "messages"."id" = "memory"."message_id");
--> statement-breakpoint
DELETE FROM "inbox_message_alias" WHERE NOT EXISTS (SELECT 1 FROM "inbox_message" WHERE "inbox_message"."id" = "inbox_message_alias"."message_id");
--> statement-breakpoint
UPDATE "automation" SET "runs_on_device_id" = NULL WHERE "runs_on_device_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "device" WHERE "device"."id" = "automation"."runs_on_device_id");
--> statement-breakpoint
UPDATE "account_preference" SET "runs_on_device_id" = NULL WHERE "runs_on_device_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "device" WHERE "device"."id" = "account_preference"."runs_on_device_id");
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_runs_on_device_id_device_id_fkey";
--> statement-breakpoint
ALTER TABLE "github_pull_request_move" VALIDATE CONSTRAINT "github_pull_request_move_WGyFC1mkVSZZ_fkey";
--> statement-breakpoint
ALTER TABLE "inbox_message_alias" VALIDATE CONSTRAINT "inbox_message_alias_message_id_inbox_message_id_fkey";
--> statement-breakpoint
ALTER TABLE "memory" VALIDATE CONSTRAINT "memory_message_id_messages_id_fkey";
--> statement-breakpoint
ALTER TABLE "memory_recall" VALIDATE CONSTRAINT "memory_recall_message_id_messages_id_fkey";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_runs_on_device_id_device_id_fkey";
