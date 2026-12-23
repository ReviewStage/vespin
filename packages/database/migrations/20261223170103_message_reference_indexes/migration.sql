-- vespin:online messages turns sandbox_owner
CREATE INDEX CONCURRENTLY IF NOT EXISTS "sandbox_owner_agent" ON "sandbox_owner" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "sandbox_owner_user" ON "sandbox_owner" ("user_id") WHERE "user_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "messages_awaits_turn" ON "messages" ("awaits_turn_id") WHERE "awaits_turn_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "messages_sender_agent" ON "messages" ("sender_agent_id") WHERE "sender_agent_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "messages_sender_automation" ON "messages" ("sender_automation_id") WHERE "sender_automation_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "turns_cancel_requested_by" ON "turns" ("cancel_requested_by") WHERE "cancel_requested_by" is not null;
