-- Nothing has declared, read or written "github_approval_request" since 20270101035915_organization_github_approval_request.
-- Dropping it drops its foreign keys to "organization" and "user", which live traffic uses, so all three are locked first,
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
			LOCK TABLE "organization", "github_approval_request", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "github_approval_request";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "github_approval_request_copy"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "github_approval_request_json"(text, timestamptz);
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
