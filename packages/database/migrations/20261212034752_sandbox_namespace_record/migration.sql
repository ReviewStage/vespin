CREATE TABLE "sandbox_namespace_record" (
	"provider" text,
	"namespace" text,
	"kind" text,
	"id" text,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sandbox_namespace_record_pkey" PRIMARY KEY("provider","namespace","kind","id")
);
--> statement-breakpoint
-- The unused-sandbox sweep reads a session's sandbox by its instance, so "agent_session_sandbox", written
-- on every agent's open, is locked first for its index, as 20261105035140_task_agent_read locks its tables,
-- after GitLab's with_lock_retries: under a short lock_timeout of its own, letting the lock go and backing
-- off holding none between attempts.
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
			LOCK TABLE "agent_session_sandbox" IN SHARE MODE;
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
CREATE INDEX "agent_session_sandbox_instance" ON "agent_session_sandbox" ("instance_id");
