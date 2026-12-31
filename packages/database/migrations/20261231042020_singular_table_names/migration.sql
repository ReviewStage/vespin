-- The eight tables are locked as 20261029021951_agent_tables_rename locks its own: in one fixed
-- order, under a lock_timeout shorter than Postgres's one-second deadlock_timeout, letting every
-- lock go and backing off between attempts, so live traffic never queues behind a wait for long.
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
			LOCK TABLE "conversations", "turns", "dispatch_waiters", "claude_session_entries", "claude_broken_sessions", "conversation_usage_models", "conversation_usage_shares", "pull_request_chapters" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "conversations" RENAME TO "conversation";
--> statement-breakpoint
ALTER TABLE "turns" RENAME TO "turn";
--> statement-breakpoint
ALTER TABLE "dispatch_waiters" RENAME TO "dispatch_waiter";
--> statement-breakpoint
ALTER TABLE "claude_session_entries" RENAME TO "claude_session_entry";
--> statement-breakpoint
ALTER TABLE "claude_broken_sessions" RENAME TO "claude_broken_session";
--> statement-breakpoint
ALTER TABLE "conversation_usage_models" RENAME TO "conversation_usage_model";
--> statement-breakpoint
ALTER TABLE "conversation_usage_shares" RENAME TO "conversation_usage_share";
--> statement-breakpoint
ALTER TABLE "pull_request_chapters" RENAME TO "pull_request_chapter";
--> statement-breakpoint
-- The release before this one still names the old tables while it serves. Each view is a plain one
-- over its table, so Postgres writes through it. A later migration drops them.
CREATE VIEW "conversations" AS SELECT * FROM "conversation";
--> statement-breakpoint
CREATE VIEW "turns" AS SELECT * FROM "turn";
--> statement-breakpoint
CREATE VIEW "dispatch_waiters" AS SELECT * FROM "dispatch_waiter";
--> statement-breakpoint
CREATE VIEW "claude_session_entries" AS SELECT * FROM "claude_session_entry";
--> statement-breakpoint
CREATE VIEW "claude_broken_sessions" AS SELECT * FROM "claude_broken_session";
--> statement-breakpoint
CREATE VIEW "conversation_usage_models" AS SELECT * FROM "conversation_usage_model";
--> statement-breakpoint
CREATE VIEW "conversation_usage_shares" AS SELECT * FROM "conversation_usage_share";
--> statement-breakpoint
CREATE VIEW "pull_request_chapters" AS SELECT * FROM "pull_request_chapter";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_agent_delegation"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "conversation"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('conversation', "conversation"."parent_conversation_id"::text))) AS "sync_lookup"("topic")
			WHERE "conversation"."id" = OLD."child_conversation_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "conversation"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('conversation', "conversation"."parent_conversation_id"::text))) AS "sync_lookup"("topic")
			WHERE "conversation"."id" = NEW."child_conversation_id"
		), '[]');
	END IF;
	FOR sync_topic IN
		SELECT DISTINCT "value" FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL ORDER BY "value"
	LOOP
		IF sync_batch <> '' AND octet_length('{"t":[' || sync_batch || ',' || sync_topic::text || '],"x":"' || sync_txid || '"}') >= 8000 THEN
			PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
			sync_batch := '';
		END IF;
		sync_batch := CASE WHEN sync_batch = '' THEN sync_topic::text ELSE sync_batch || ',' || sync_topic::text END;
	END LOOP;
	IF sync_batch <> '' THEN
		PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
	END IF;
	RETURN NULL;
END
$app_sync$;
