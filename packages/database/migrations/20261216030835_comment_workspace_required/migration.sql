-- Every media comment thread and comment names its workspace. 20261216022226_comment_threads_on_attachment
-- backfilled `workspace_id` from each row's task but left it nullable, so a service still running the code before it
-- could write on; what such a service wrote since is backfilled here, a thread first from its task, then from the
-- workspace its picture belongs to, and a comment from its thread, then from its own task, and then the columns are
-- NOT NULL. A row no owner names would fail the constraint rather than be deleted: every thread has a task or a
-- picture and every comment a thread, all of which cascade, so none is expected. The backfill checks its foreign key
-- on "organization", so that table's SHARE ROW EXCLUSIVE lock is taken before the comment tables' own, in the order a
-- workspace's delete cascades through them, and all first, under a short lock_timeout of their own, letting them go
-- and backing off holding nothing between attempts, so no write lands between the backfill and the constraint.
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
			LOCK TABLE "description_comment_thread", "description_comment" IN ACCESS EXCLUSIVE MODE;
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
UPDATE "description_comment_thread" SET "workspace_id" = "task"."organization_id"
FROM "task"
WHERE "task"."id" = "description_comment_thread"."task_id" AND "description_comment_thread"."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "description_comment_thread" SET "workspace_id" = coalesce(
	"picture"."organization_id",
	(SELECT "agent"."organization_id" FROM "agent" WHERE "agent"."conversation_id" = "picture"."conversation_id"),
	(SELECT "inbox_item"."organization_id" FROM "inbox_item" WHERE "inbox_item"."id" = "picture"."inbox_item_id"),
	(SELECT "task"."organization_id" FROM "task" WHERE "task"."id" = "picture"."task_id")
)
FROM "attachment" AS "picture"
WHERE "picture"."id" = "description_comment_thread"."attachment_id" AND "description_comment_thread"."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "description_comment" SET "workspace_id" = "description_comment_thread"."workspace_id"
FROM "description_comment_thread"
WHERE "description_comment_thread"."id" = "description_comment"."thread_id" AND "description_comment"."workspace_id" IS NULL;--> statement-breakpoint
UPDATE "description_comment" SET "workspace_id" = "task"."organization_id"
FROM "task"
WHERE "task"."id" = "description_comment"."task_id" AND "description_comment"."workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "description_comment" ALTER COLUMN "workspace_id" SET NOT NULL;
