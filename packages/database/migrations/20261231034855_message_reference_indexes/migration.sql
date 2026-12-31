-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "messages_awaits_turn";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "messages_awaits_turn" ON "messages" ("awaits_turn_id") WHERE "awaits_turn_id" is not null;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "messages_sender_agent";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "messages_sender_agent" ON "messages" ("sender_agent_id") WHERE "sender_agent_id" is not null;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "messages_sender_automation";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "messages_sender_automation" ON "messages" ("sender_automation_id") WHERE "sender_automation_id" is not null;
