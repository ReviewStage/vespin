-- A member's Managers are found by their workspaces and kind. 20261203212430_agent_org_manager indexed them
-- partially, on kind = 'manager', which a cached statement's generic plan never uses, since it binds the kind
-- as a parameter no partial predicate matches; so kind becomes a column of the index instead. The migrator
-- runs every folder inside one transaction, so CONCURRENTLY is unavailable here. Measured on a branch of the
-- luke project 2026-12-03: agent held 14,110 rows in 2,208 pages, and the build read it in 17 ms. The drop
-- takes the table's ACCESS EXCLUSIVE lock, which reads wait on too, so it is taken first as
-- 20261202011120_task_manager takes it: under a short lock_timeout of its own, letting it go and backing off
-- holding none between attempts, so no read or write queues behind a migration waiting on a long transaction,
-- and the lock is then held for the build's milliseconds alone.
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
			LOCK TABLE "agent" IN ACCESS EXCLUSIVE MODE;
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
CREATE INDEX IF NOT EXISTS "agent_org_kind" ON "agent" ("organization_id","kind");
--> statement-breakpoint
DROP INDEX IF EXISTS "agent_org_manager";
