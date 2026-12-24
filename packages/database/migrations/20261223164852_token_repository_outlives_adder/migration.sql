-- Dropping the key locks "user" too, which every request reads, so both locks are taken under a short
-- lock_timeout and retried. The table held 16 rows on 2026-12-23, so the new key is validated as it is added.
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
			LOCK TABLE "user", "workspace_token_repository" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "workspace_token_repository" ALTER COLUMN "added_by_user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspace_token_repository" DROP CONSTRAINT "workspace_token_repository_added_by_user_id_user_id_fkey", ADD CONSTRAINT "workspace_token_repository_added_by_user_id_user_id_fkey" FOREIGN KEY ("added_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;
