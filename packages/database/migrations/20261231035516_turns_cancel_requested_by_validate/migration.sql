-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "turns_cancel_requested_by";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "turns_cancel_requested_by" ON "turns" ("cancel_requested_by") WHERE "cancel_requested_by" is not null;
--> statement-breakpoint
UPDATE "turns" SET "cancel_requested_by" = NULL
WHERE "cancel_requested_by" IS NOT NULL
	AND NOT EXISTS (SELECT 1 FROM "agent" WHERE "agent"."id" = "turns"."cancel_requested_by");
--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_cancel_requested_by_agent_id_fkey";
