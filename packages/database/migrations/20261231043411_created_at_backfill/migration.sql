-- no-transaction
-- Rows older than the column, 1,000 heap pages a commit. Every row written since has a value, so
-- the pages standing at the start are all there is. Sync does not watch "created_at" until the next
-- migration, so this wakes no reader.
DO $$
DECLARE
	target regclass;
	pages bigint;
	page bigint;
BEGIN
	FOREACH target IN ARRAY ARRAY['description_revision', 'task_page_version', 'sync_log']::regclass[] LOOP
		pages := pg_relation_size(target) / current_setting('block_size')::bigint;
		page := 0;
		WHILE page < pages LOOP
			EXECUTE format(
				'UPDATE %s SET "created_at" = "at" WHERE ctid >= ''(%s,0)'' AND ctid < ''(%s,0)'' AND "created_at" IS NULL',
				target, page, page + 1000
			);
			COMMIT;
			page := page + 1000;
		END LOOP;
	END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE "description_revision" VALIDATE CONSTRAINT "description_revision_created_at_set";--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "task_page_version_created_at_set";--> statement-breakpoint
ALTER TABLE "sync_log" VALIDATE CONSTRAINT "sync_log_created_at_set";
