-- Every attachment names its workspace: chat pictures were written without `organization_id`, as were task files kept
-- before the column. Each takes the workspace of its conversation's agent, or of the parent conversation's agent for a
-- worker's picture, else its task's. The column stays nullable here, so a service still running the code before this one
-- writes on; a later migration backfills what that wrote and makes it NOT NULL.
-- The backfill checks its foreign key on "organization", so that table's lock is taken before the attachment table's
-- own, in the order a workspace's delete cascades through them, under a short lock_timeout, letting both go and
-- backing off holding nothing between attempts. Reads go on throughout.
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
			LOCK TABLE "attachment" IN SHARE ROW EXCLUSIVE MODE;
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
-- With the locks held, no statement below waits on another; one that does gives up rather than
-- queueing live traffic behind it.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
-- No reader draws an attachment's workspace, and a sync log row for each would overflow every service's tail and have
-- each open client read everything again. The lock keeps out any other write while the trigger is off.
ALTER TABLE "attachment" DISABLE TRIGGER "app_sync_update";
--> statement-breakpoint
UPDATE "attachment" SET "organization_id" = "owner"."organization_id"
FROM (
	SELECT "unowned"."id", coalesce("agent"."organization_id", "task"."organization_id") AS "organization_id"
	FROM "attachment" AS "unowned"
	LEFT JOIN "conversations" ON "conversations"."id" = "unowned"."conversation_id"
	LEFT JOIN "agent" ON "agent"."conversation_id" = coalesce("conversations"."parent_conversation_id", "conversations"."id")
	LEFT JOIN "task" ON "task"."id" = "unowned"."task_id"
	WHERE "unowned"."organization_id" IS NULL
) AS "owner"
WHERE "owner"."id" = "attachment"."id" AND "owner"."organization_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "attachment" ENABLE TRIGGER "app_sync_update";
