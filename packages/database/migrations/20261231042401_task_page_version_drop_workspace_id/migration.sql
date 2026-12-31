-- Every release now serving names only "organization_id" and writes each page's row itself, so "workspace_id" goes with
-- its index and foreign key, and so do the two triggers that read it for the release before.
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
			LOCK TABLE "organization", "task_page_version" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "mirror_workspace_id" ON "task_page_version";--> statement-breakpoint
DROP TRIGGER IF EXISTS "page_from_version" ON "task_page_version";--> statement-breakpoint
DROP FUNCTION IF EXISTS "mirror_workspace_id"();--> statement-breakpoint
DROP FUNCTION IF EXISTS "page_from_version"();--> statement-breakpoint
ALTER TABLE "task_page_version" DROP COLUMN IF EXISTS "workspace_id";
