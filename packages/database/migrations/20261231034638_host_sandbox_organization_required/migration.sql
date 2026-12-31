-- Dropping a foreign key locks the table it references as well, and every request reads "organization", so both
-- locks are taken first, letting go and backing off between attempts. The key and the NOT NULL are left NOT VALID,
-- which already refuses new rows; the next folder checks the rows that stand.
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
			LOCK TABLE "organization", "host_sandbox" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "host_sandbox" ADD CONSTRAINT "host_sandbox_organization_id_not_null" NOT NULL "organization_id" NOT VALID;--> statement-breakpoint
ALTER TABLE "host_sandbox" DROP CONSTRAINT "host_sandbox_organization_id_organization_id_fkey", ADD CONSTRAINT "host_sandbox_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE NOT VALID;
