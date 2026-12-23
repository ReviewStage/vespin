-- vespin:online task
DO $$
DECLARE
	changed integer;
BEGIN
	LOOP
		UPDATE "task" SET "size" = 0 WHERE "id" IN (SELECT "id" FROM "task" WHERE "size" IS NULL LIMIT 1000 FOR UPDATE SKIP LOCKED);
		GET DIAGNOSTICS changed = ROW_COUNT;
		COMMIT;
		EXIT WHEN changed = 0;
	END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT IF EXISTS "task_size";
