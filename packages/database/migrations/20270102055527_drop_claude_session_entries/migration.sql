-- Contract step of 20261231145518_claude_session_segment: drop "claude_session_entries" and "claude_broken_sessions",
-- which nothing has read or written since that change deployed. The locks are taken first, letting go and backing off
-- between attempts, as 20261231145518 does; dropping a foreign key also locks "conversations". The objects the entries
-- named are tombstoned by 20270102055535_tombstone_session_entry_blobs, a transaction of its own, so that no scan of
-- "claude_session_blob" runs while "conversations" is locked.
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
			LOCK TABLE "conversations", "claude_session_entries", "claude_broken_sessions" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE "claude_session_entries";
--> statement-breakpoint
DROP TABLE "claude_broken_sessions";
--> statement-breakpoint
DROP FUNCTION "claude_session_blob_refs"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
