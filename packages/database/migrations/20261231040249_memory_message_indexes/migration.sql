-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "memory_message";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "memory_message" ON "memory" ("message_id") WHERE "message_id" is not null;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "memory_recall_message";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "memory_recall_message" ON "memory_recall" ("message_id") WHERE "message_id" is not null;
