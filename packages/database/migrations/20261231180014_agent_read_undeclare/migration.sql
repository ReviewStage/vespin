-- "read_state" holds a member's mark of an agent's chat now, under target_kind 'agent', and "agent_read" is declared
-- no longer. Each mark is copied over as it stands. One already in "read_state" is newer, so it is left alone and a
-- second run writes nothing. The table stays one deployment longer, because the release before this one still reads
-- and writes it while this one migrates; the next release's migration drops it (apps/web/server/README.md, "Dropping
-- a column"). It is no longer synced, so its capture goes now, last, so that release waits on the lock for a moment
-- and not for the copy.
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
SELECT "user_id", 'agent', "agent_id"::text, '', "read_through", "marked_unread"
FROM "agent_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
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
			LOCK TABLE "agent_read" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_agent_read"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
