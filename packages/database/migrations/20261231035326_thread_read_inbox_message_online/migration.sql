-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "thread_read_inbox_message";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "thread_read_inbox_message" ON "thread_read" ("inbox_message_id","user_id");
--> statement-breakpoint
ALTER TABLE "thread_read" VALIDATE CONSTRAINT "thread_read_inbox_message_id_inbox_message_id_fkey";
--> statement-breakpoint
ALTER TABLE "thread_read" VALIDATE CONSTRAINT "thread_read_thread";
