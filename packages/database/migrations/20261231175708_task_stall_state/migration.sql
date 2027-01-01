-- "task_stall" becomes "task"."stall_state". Nothing declares the table from this release on, but the release before it still
-- reads and writes it while this one migrates, so it stays, and the next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column"). "task" is locked first, under a short lock_timeout, holding nothing between
-- attempts. The task capture ignores the column, so its triggers stand as they are and the backfill wakes no reader.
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
			LOCK TABLE "task" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "stall_state" jsonb;
--> statement-breakpoint
-- Times are written as the app writes them, in UTC to the millisecond.
UPDATE "task" SET "stall_state" = jsonb_build_object(
	'nudgedAt', to_char("task_stall"."nudged_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
	'nudgedAgentId', "task_stall"."nudged_agent_id",
	'nudgeLineId', "task_stall"."nudge_line_id",
	'nudges', "task_stall"."nudges",
	'escalatedAt', to_char("task_stall"."escalated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
)
FROM "task_stall"
WHERE "task_stall"."task_id" = "task"."id" AND "task"."stall_state" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_stalled" ON "task" ("id") WHERE "stall_state" is not null;
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
