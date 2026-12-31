-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "conversations_standing_main";--> statement-breakpoint
ALTER TABLE "conversations" VALIDATE CONSTRAINT "conversations_kind";--> statement-breakpoint
ALTER TABLE "conversations" VALIDATE CONSTRAINT "conversations_child_parent";
