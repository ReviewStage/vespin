-- A person page counts a member's live agents, and lists their newest, by user_id and archived_at. The
-- existing agent_user_idempotency index leads with user_id, but one member owns about 70% of agent rows, so
-- the planner scans the heap; live agents are about 6% of rows, so a partial index on them is selective for
-- everyone. The migrator runs every folder inside one transaction, so CONCURRENTLY is unavailable here.
-- Measured on a branch of production 2026-12-07: agent held 15,129 rows (930 live) in a 19 MB heap, and the
-- index took the heaviest member's count from 2,482 pages read to 62. As 20261105144345_agent_on_branch_indexes
-- does, the agent row's SHARE lock is taken first under a short lock_timeout of its own, letting it go and
-- backing off holding none between attempts, so no turn's write queues behind a build waiting on a long
-- transaction. Once taken, the lock is held until the deploy's pending migrations commit together; the build
-- itself reads the whole heap, as 20261203220433_agent_org_kind's read 14,110 rows in 17 ms.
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
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_user_live" ON "agent" ("user_id") WHERE "archived_at" is null;
