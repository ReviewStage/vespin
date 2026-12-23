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
			LOCK TABLE "sync_log" IN ACCESS EXCLUSIVE MODE;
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
CREATE SEQUENCE "sync_log_id_seq" AS bigint;
--> statement-breakpoint
ALTER TABLE "sync_log" ADD COLUMN "id" bigint;
--> statement-breakpoint
ALTER SEQUENCE "sync_log_id_seq" OWNED BY "sync_log"."id";
--> statement-breakpoint
ALTER TABLE "sync_log" ALTER COLUMN "id" SET DEFAULT nextval('sync_log_id_seq');
--> statement-breakpoint
ALTER TABLE "sync_log" ADD CONSTRAINT "sync_log_id_not_null" NOT NULL "id" NOT VALID;
