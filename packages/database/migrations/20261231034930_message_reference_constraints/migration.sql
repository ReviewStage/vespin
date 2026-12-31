-- Each foreign key locks "messages" and the table it references against writes. All four are locked
-- up front as 20261029021951 does it, so a live transaction holding one of them is never the one a
-- deadlock aborts. NOT VALID reads no row, so the locks last only for the catalog change.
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
			LOCK TABLE "agent", "automation", "turns", "messages" IN SHARE ROW EXCLUSIVE MODE;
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
ALTER TABLE "messages" ADD CONSTRAINT "messages_awaits_turn_id_turns_id_fkey" FOREIGN KEY ("awaits_turn_id") REFERENCES "turns"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_agent_id_agent_id_fkey" FOREIGN KEY ("sender_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_automation_id_automation_id_fkey" FOREIGN KEY ("sender_automation_id") REFERENCES "automation"("id") ON DELETE SET NULL NOT VALID;
