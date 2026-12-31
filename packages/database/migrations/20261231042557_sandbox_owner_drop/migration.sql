-- Nothing has declared, read or written "sandbox_owner" since 20261231042042_sandbox_owner_undeclare, and since
-- 20261231042438_sandbox_ids_required the code writes "sandbox" and "sandbox_id" itself, so the triggers that did go
-- too. Dropping the table drops its foreign keys, which locks the tables they reference, and live traffic uses those:
-- all are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "organization", "agent", "sandbox", "host_sandbox", "agent_sandbox", "agent_session_sandbox", "sandbox_owner" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER "sandbox_identity_link" ON "host_sandbox";
--> statement-breakpoint
DROP TRIGGER "sandbox_identity_mirror" ON "host_sandbox";
--> statement-breakpoint
DROP TRIGGER "sandbox_identity_link" ON "agent_sandbox";
--> statement-breakpoint
DROP TRIGGER "sandbox_identity_mirror" ON "agent_sandbox";
--> statement-breakpoint
DROP TRIGGER "sandbox_identity_link" ON "agent_session_sandbox";
--> statement-breakpoint
DROP TRIGGER "sandbox_identity_mirror" ON "agent_session_sandbox";
--> statement-breakpoint
DROP TABLE "sandbox_owner";
--> statement-breakpoint
DROP FUNCTION "sandbox_identity_link"();
--> statement-breakpoint
DROP FUNCTION "sandbox_identity_mirror"();
