-- A member's Managers are found by their workspaces, which every Manager threads look starts from. The
-- migrator runs every folder inside one transaction, so CONCURRENTLY is unavailable here. Measured on a
-- branch of the luke project 2026-12-03 21:30 UTC: agent held 14,110 rows (173 Managers) in a 17 MB heap
-- of 2,208 pages, and the build read it in 17 ms. So it holds the table's SHARE lock for milliseconds and
-- needs no online step before the deploy. Note that the agent row is written on every turn, so its lock
-- is taken first as 20261105144345_agent_on_branch_indexes takes it: under a short lock_timeout of its
-- own, letting it go and backing off holding none between attempts, so no turn's write queues behind a
-- build waiting on a long transaction.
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
			LOCK TABLE "agent" IN SHARE MODE;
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
CREATE INDEX IF NOT EXISTS "agent_org_manager" ON "agent" ("organization_id") WHERE "kind" = 'manager';
