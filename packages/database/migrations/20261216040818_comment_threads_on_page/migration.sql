-- A page comment thread may be homed on its page alone, for a page shown on no task (a Manager's or an agent's): the
-- home check lets a thread stand on its `page_id`, and its `workspace_id`, NOT NULL since
-- 20261216030835_comment_workspace_required, names the page's workspace and so deletes the thread with it, as the page
-- is deleted; a thread on a task's page still sets `task_id`. An index reads a page's threads by `page_id`. The check
-- and the index take the thread table's own lock, so it is taken first, as 20261203232837_workspace_pages takes its
-- locks: under a short lock_timeout of its own, letting it go and backing off holding none between attempts.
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
			LOCK TABLE "description_comment_thread" IN ACCESS EXCLUSIVE MODE;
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
CREATE INDEX "description_comment_thread_on_page" ON "description_comment_thread" ("page_id","created_at") WHERE "page_id" is not null;--> statement-breakpoint
ALTER TABLE "description_comment_thread" DROP CONSTRAINT "description_comment_thread_home", ADD CONSTRAINT "description_comment_thread_home" CHECK ("task_id" is not null or "attachment_id" is not null or "page_id" is not null);
