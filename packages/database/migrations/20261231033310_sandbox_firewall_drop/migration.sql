-- Nothing has declared, read or written "sandbox_firewall" or "sandbox_firewall_clone" since 20261212030240_sandbox_firewall_undeclare.
-- Dropping them drops their foreign keys to "user" and "agent", which live traffic uses, so all four are locked first,
-- under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "agent", "sandbox_firewall", "sandbox_firewall_clone" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "sandbox_firewall";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_firewall_clone";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
