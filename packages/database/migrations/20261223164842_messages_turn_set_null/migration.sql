-- Dropping a foreign key locks the table it references as well, so both locks are taken first as
-- 20261029021951 takes its own: under a short lock_timeout, letting go and backing off between attempts.
-- The key is swapped in one statement and left NOT VALID, since checking 522,000 messages here would hold
-- both locks throughout; 20261223164902_validate_actor_keys checks them in a transaction of its own.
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
			LOCK TABLE "turns", "messages" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "messages" DROP CONSTRAINT "messages_turn_id_turns_id_fk", ADD CONSTRAINT "messages_turn_id_turns_id_fkey" FOREIGN KEY ("turn_id") REFERENCES "turns"("id") ON DELETE SET NULL NOT VALID;
