-- vespin:online messages
CREATE INDEX CONCURRENTLY IF NOT EXISTS "messages_sender_user_id" ON "messages" ("sender_user_id") WHERE "sender_user_id" is not null;