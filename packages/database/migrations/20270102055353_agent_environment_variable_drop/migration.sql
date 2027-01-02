-- Nothing has declared, read or written "agent_environment_variable" since
-- 20261231192752_agent_environment_variable_fold, save the trigger function below and the mirror that release put on it,
-- which goes with it. Dropping the table drops its foreign keys to "agent" and "user", which live traffic uses, so all
-- three are locked first, under a short lock_timeout, holding nothing between attempts.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	IF to_regclass('public.agent_environment_variable') IS NULL THEN
		RETURN;
	END IF;
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "user", "agent", "agent_environment_variable" IN ACCESS EXCLUSIVE MODE;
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
CREATE OR REPLACE FUNCTION "manager_member_left"() RETURNS trigger LANGUAGE plpgsql AS $manager_member_left$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "agent" WHERE "id" = OLD."agent_id")
		OR EXISTS (SELECT 1 FROM "manager_everyone" WHERE "agent_id" = OLD."agent_id") THEN
		RETURN NULL;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM "manager_member" WHERE "agent_id" = OLD."agent_id") THEN
		DELETE FROM "workspace_environment_variable" WHERE "agent_id" = OLD."agent_id";
	END IF;
	IF OLD."role" = 'owner' THEN
		UPDATE "agent" SET "allowed_servers" = NULL WHERE "id" = OLD."agent_id" AND "allowed_servers" IS NOT NULL;
	END IF;
	RETURN NULL;
END
$manager_member_left$;
--> statement-breakpoint
DROP TABLE IF EXISTS "agent_environment_variable";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "agent_environment_variable_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
