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
			LOCK TABLE "organization" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "conversations", "inbox_message", "description_revision", "voice_call" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "conversations" ADD COLUMN "organization_id" text CONSTRAINT "conversations_organization_id_organization_id_fkey" REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_message" ADD COLUMN "organization_id" text CONSTRAINT "inbox_message_organization_id_organization_id_fkey" REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "description_revision" ADD COLUMN "organization_id" text CONSTRAINT "description_revision_organization_id_organization_id_fkey" REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "voice_call" ADD COLUMN "organization_id" text CONSTRAINT "voice_call_organization_id_organization_id_fkey" REFERENCES "organization"("id") ON DELETE CASCADE;
