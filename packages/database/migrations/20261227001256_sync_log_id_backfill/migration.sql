SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
UPDATE "sync_log" SET "id" = nextval('sync_log_id_seq') WHERE "id" IS NULL;
--> statement-breakpoint
ALTER TABLE "sync_log" VALIDATE CONSTRAINT "sync_log_id_not_null";
