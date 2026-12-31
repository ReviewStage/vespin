-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "messages_sender_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "messages_sender_user_id" ON "messages" ("sender_user_id") WHERE "sender_user_id" IS NOT NULL;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "messages_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "messages_user_id" ON "messages" ("user_id") WHERE "user_id" IS NOT NULL;
