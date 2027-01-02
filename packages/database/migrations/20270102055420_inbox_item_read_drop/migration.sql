-- Nothing has declared or read "inbox_item_read" since 20261231180137_inbox_item_read_to_read_state, whose trigger
-- mirrored into "read_state" every mark the release before it still wrote here, so nothing is left to copy.
-- Dropping the table drops its foreign keys to "inbox_item" and "user", which live traffic uses, so all three are
-- locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "inbox_item", "inbox_item_read", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "inbox_item_read_mirror" ON "inbox_item_read";
--> statement-breakpoint
DROP TABLE "inbox_item_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "inbox_item_read_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
