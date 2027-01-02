-- Nothing has declared or read "workspace_sandbox_size" since 20261231180146_sandbox_size_to_settings, and only the release
-- before that one wrote it, through the trigger that copies each size to its workspace's settings. Any size still newer than
-- those settings moves there before the table and its trigger go. Dropping the table drops its foreign key to
-- "organization", which live traffic uses, so both are locked first, under a short lock_timeout, holding nothing between
-- attempts.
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
			LOCK TABLE "organization", "workspace_sandbox_size" IN ACCESS EXCLUSIVE MODE;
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
UPDATE "organization" SET "settings" = "settings" || jsonb_build_object('sandboxSize', jsonb_build_object(
	'vcpus', "size"."vcpus",
	'updatedAt', to_char("size"."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
))
FROM "workspace_sandbox_size" AS "size"
WHERE "size"."organization_id" = "organization"."id"
	AND coalesce(("settings" #>> '{sandboxSize,updatedAt}')::timestamptz, '-infinity') < date_trunc('milliseconds', "size"."updated_at");
--> statement-breakpoint
DROP TABLE IF EXISTS "workspace_sandbox_size";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "workspace_sandbox_size_copy"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
