-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "inbox_message_alias_message";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "inbox_message_alias_message" ON "inbox_message_alias" ("message_id");
--> statement-breakpoint
-- An alias whose message was deleted before the key existed leads nowhere.
DELETE FROM "inbox_message_alias" WHERE NOT EXISTS (SELECT 1 FROM "inbox_message" WHERE "inbox_message"."id" = "inbox_message_alias"."message_id");
--> statement-breakpoint
ALTER TABLE "inbox_message_alias" VALIDATE CONSTRAINT "inbox_message_alias_message_id_inbox_message_id_fkey";
