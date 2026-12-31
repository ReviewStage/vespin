-- no-transaction
DO $$
DECLARE
	batch_blocks constant bigint := 100;
	last_block bigint := pg_relation_size('sync_log') / current_setting('block_size')::bigint;
BEGIN
	FOR first_block IN 0..last_block BY batch_blocks LOOP
		UPDATE "sync_log" SET "id" = nextval('sync_log_id_seq')
		WHERE ctid >= format('(%s,0)', first_block)::tid
			AND ctid < format('(%s,0)', first_block + batch_blocks)::tid
			AND "id" IS NULL;
		COMMIT;
	END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE "sync_log" VALIDATE CONSTRAINT "sync_log_id_not_null";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "sync_log_pkey";
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "sync_log_pkey" ON "sync_log" ("id");
