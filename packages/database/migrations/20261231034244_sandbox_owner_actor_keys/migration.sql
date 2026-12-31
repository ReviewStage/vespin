-- The new keys lock "user" and "agent", which every turn writes, as well as "sandbox_owner", so all three are
-- taken first, in the order an account's delete cascades, letting go and backing off between attempts. The keys
-- are left NOT VALID: production held 39 rows naming a deleted agent on 2026-12-31, which the next folder clears.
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
			LOCK TABLE "user", "agent", "sandbox_owner" IN SHARE ROW EXCLUSIVE MODE;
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
ALTER TABLE "sandbox_owner" ADD CONSTRAINT "sandbox_owner_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL NOT VALID;--> statement-breakpoint
ALTER TABLE "sandbox_owner" ADD CONSTRAINT "sandbox_owner_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
