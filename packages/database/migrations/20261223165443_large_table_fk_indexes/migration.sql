-- vespin:online attachment description_revision inbox_message native_call_key
CREATE INDEX CONCURRENTLY IF NOT EXISTS "attachment_organization_id" ON "attachment" ("organization_id") WHERE "organization_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "attachment_user_id" ON "attachment" ("user_id") WHERE "user_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "description_revision_agent_id" ON "description_revision" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "description_revision_user_id" ON "description_revision" ("user_id") WHERE "user_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbox_message_addressee_id" ON "inbox_message" ("addressee_id") WHERE "addressee_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbox_message_user_id" ON "inbox_message" ("user_id") WHERE "user_id" is not null;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "native_call_key_conversation_id" ON "native_call_key" ("conversation_id");