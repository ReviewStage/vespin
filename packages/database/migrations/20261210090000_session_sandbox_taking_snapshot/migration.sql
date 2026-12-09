-- agent_session_sandbox takes three columns and a partial index, and is written on every sandbox open, so it is
-- locked first, after GitLab's with_lock_retries
-- (https://docs.gitlab.com/development/migration_style_guide/#retry-mechanism-when-acquiring-database-locks):
-- under a short lock_timeout of its own, letting the lock go and backing off holding none between attempts. The
-- columns are new and null on every row, so the partial index builds over no entry, reading the heap once.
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
			LOCK TABLE "agent_session_sandbox" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "agent_session_sandbox" ADD COLUMN "taking_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD COLUMN "taking_source" text;--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD COLUMN "taking_snapshot_id" text;--> statement-breakpoint
CREATE INDEX "agent_session_sandbox_taking" ON "agent_session_sandbox" ("taking_since") WHERE "taking_since" is not null;
