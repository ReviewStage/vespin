-- "live_activity" is declared no longer: this release keeps its two tokens on "push_device" and the rest in Redis. The
-- release before it still reads and writes the table while this one migrates, so a trigger copies the tokens that
-- release writes. The next release's migration drops the table and the trigger
-- (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "push_device", "live_activity" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "push_device" ADD COLUMN IF NOT EXISTS "live_activity_start_token" text, ADD COLUMN IF NOT EXISTS "live_activity_token" text;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "live_activity_token_mirror"() RETURNS trigger LANGUAGE plpgsql AS $live_activity_token_mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		UPDATE "push_device" SET "live_activity_start_token" = NULL, "live_activity_token" = NULL WHERE "id" = OLD."push_device_id";
	ELSE
		UPDATE "push_device" SET "live_activity_start_token" = NEW."start_token", "live_activity_token" = NEW."activity_token" WHERE "id" = NEW."push_device_id";
	END IF;
	RETURN NULL;
END
$live_activity_token_mirror$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "live_activity_token_mirror" ON "live_activity";
--> statement-breakpoint
CREATE TRIGGER "live_activity_token_mirror" AFTER INSERT OR DELETE OR UPDATE OF "start_token", "activity_token" ON "live_activity" FOR EACH ROW EXECUTE FUNCTION "live_activity_token_mirror"();
--> statement-breakpoint
UPDATE "push_device" SET "live_activity_start_token" = "live_activity"."start_token", "live_activity_token" = "live_activity"."activity_token"
FROM "live_activity" WHERE "live_activity"."push_device_id" = "push_device"."id";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
