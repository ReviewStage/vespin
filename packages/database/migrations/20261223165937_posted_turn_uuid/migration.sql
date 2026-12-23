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
			LOCK TABLE "turns" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "github_mention_agent", "slack_agent_thread" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "github_mention_agent" ADD COLUMN "posted_turn_uuid" uuid;--> statement-breakpoint
ALTER TABLE "slack_agent_thread" ADD COLUMN "posted_turn_uuid" uuid;--> statement-breakpoint
CREATE INDEX "github_mention_agent_posted_turn_uuid" ON "github_mention_agent" ("posted_turn_uuid") WHERE "posted_turn_uuid" is not null;--> statement-breakpoint
CREATE INDEX "slack_agent_thread_posted_turn_uuid" ON "slack_agent_thread" ("posted_turn_uuid") WHERE "posted_turn_uuid" is not null;--> statement-breakpoint
ALTER TABLE "github_mention_agent" ADD CONSTRAINT "github_mention_agent_posted_turn_uuid_turns_id_fkey" FOREIGN KEY ("posted_turn_uuid") REFERENCES "turns"("id") ON DELETE SET NULL NOT VALID;--> statement-breakpoint
ALTER TABLE "slack_agent_thread" ADD CONSTRAINT "slack_agent_thread_posted_turn_uuid_turns_id_fkey" FOREIGN KEY ("posted_turn_uuid") REFERENCES "turns"("id") ON DELETE SET NULL NOT VALID;
