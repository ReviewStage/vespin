-- Every page names its workspace. 20261203222651_workspace_pages backfilled `workspace_id` from each row's task
-- but left it nullable, so a service still running the code before it could write on; what such a service wrote
-- since is backfilled here, first from the row's task, then, for a row shown on no task, from the agent it stands
-- on. A row neither names (its task and its agent both gone, so no member could be told which workspace it was
-- of) is deleted, and then the column is NOT NULL. The backfill checks its foreign key on "organization", so
-- that table's SHARE ROW EXCLUSIVE lock is taken before the page table's own, in the order a workspace's delete
-- cascades through them, and both first, under a short lock_timeout of their own, letting them go and backing
-- off holding nothing between attempts, so no write lands between the backfill and the constraint.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "organization" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "task_page_version" IN ACCESS EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
-- With the lock held, no statement below waits on another; one that does gives up rather than
-- queueing live traffic behind it.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
UPDATE "task_page_version" SET "workspace_id" = "task"."organization_id"
FROM "task"
WHERE "task"."id" = "task_page_version"."task_id" AND "task_page_version"."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "task_page_version" SET "workspace_id" = "agent"."organization_id"
FROM "agent"
WHERE "agent"."id" = "task_page_version"."agent_id" AND "task_page_version"."workspace_id" IS NULL;--> statement-breakpoint
DELETE FROM "task_page_version" WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "task_page_version" ALTER COLUMN "workspace_id" SET NOT NULL;
