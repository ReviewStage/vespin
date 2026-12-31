-- no-transaction
-- Rows whose message was deleted before the keys existed get what the keys now do on a delete.
UPDATE "memory" SET "message_id" = NULL WHERE "message_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "messages" WHERE "messages"."id" = "memory"."message_id");
--> statement-breakpoint
DELETE FROM "memory_recall" WHERE "message_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "messages" WHERE "messages"."id" = "memory_recall"."message_id");
--> statement-breakpoint
ALTER TABLE "memory" VALIDATE CONSTRAINT "memory_message_id_messages_id_fkey";
--> statement-breakpoint
ALTER TABLE "memory_recall" VALIDATE CONSTRAINT "memory_recall_message_id_messages_id_fkey";
