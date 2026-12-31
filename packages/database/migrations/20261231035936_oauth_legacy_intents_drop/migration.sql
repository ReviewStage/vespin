-- Nothing has declared, read or written these five since 20261231035754_oauth_legacy_intents_undeclare.
-- Dropping these drops their foreign keys to "user", "organization" and "member", which live traffic uses, so all are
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
			LOCK TABLE "user", "organization", "member", "account_chatgpt_device_login", "account_gemini_plan_login",
				"github_connect_intent", "github_install_intent", "integration_install_intent" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "account_chatgpt_device_login";
--> statement-breakpoint
DROP TABLE IF EXISTS "account_gemini_plan_login";
--> statement-breakpoint
DROP TABLE IF EXISTS "github_connect_intent";
--> statement-breakpoint
DROP TABLE IF EXISTS "github_install_intent";
--> statement-breakpoint
DROP TABLE IF EXISTS "integration_install_intent";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
