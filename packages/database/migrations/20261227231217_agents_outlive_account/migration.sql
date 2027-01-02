-- A key's swap locks both of its tables, so all seven are taken first, letting go and backing off between
-- attempts, as 20261227223036 does. Each key is swapped in one statement and left NOT VALID, since checking
-- every message here would hold the locks throughout; the next folder checks them in its own transaction.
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
			LOCK TABLE "user", "agent", "automation", "automation_run", "conversations", "turns", "messages" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "agent" DROP CONSTRAINT "agent_user_id_user_id_fkey", ADD CONSTRAINT "agent_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "automation" DROP CONSTRAINT "automation_user_id_user_id_fkey", ADD CONSTRAINT "automation_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "automation_run" DROP CONSTRAINT "automation_run_user_id_user_id_fkey", ADD CONSTRAINT "automation_run_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversations" DROP CONSTRAINT "conversations_user_id_user_id_fk", ADD CONSTRAINT "conversations_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages" DROP CONSTRAINT "messages_user_id_user_id_fk", ADD CONSTRAINT "messages_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "turns" DROP CONSTRAINT "turns_user_id_user_id_fk", ADD CONSTRAINT "turns_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
