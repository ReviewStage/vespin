-- The Drafts & sent page lists a member's own sent lines, newest first, in two places: Manager chats and
-- inbox threads (inbox_message by user_id where the author is a member) and coding agents' transcripts
-- (messages by sender_user_id). Neither table had an index that leads with the author. The migrator runs
-- every folder inside one transaction, so CONCURRENTLY is unavailable here. As 20261207204236_agent_user_live
-- does, each table's SHARE lock is taken first under a short lock_timeout of its own, letting it go and
-- backing off holding none between attempts, so no turn's write queues behind a build waiting on a long
-- transaction.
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
			LOCK TABLE "inbox_message", "messages" IN SHARE MODE;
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
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_message_member_created" ON "inbox_message" ("user_id","created_at") WHERE "author" = 'member';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "messages_sender_user_created" ON "messages" ("sender_user_id","created_at") WHERE "sender_user_id" is not null;
