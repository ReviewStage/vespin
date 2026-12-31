-- no-transaction
-- Copies the reactions given before the "reaction_mirror_*" triggers into "reaction", committing each batch. A batch
-- holds its source rows, so none can be taken back between their read and their copy, and passes over rows a live
-- write holds, which a later pass takes. lock_timeout is under deadlock_timeout (1 s), so where the two would deadlock
-- it is the batch that gives way. Run again, it copies only what is still missing. A reaction whose message is gone has
-- nothing to hang on and is not copied.
SET lock_timeout = '500ms';
--> statement-breakpoint
DO $$
DECLARE
	v_sources constant text[] := ARRAY[
		'SELECT "reaction_message_of_line"(s."reactor_agent_id", s."line_id") AS "message_id", NULL::text AS "reactor_user_id", s."reactor_agent_id" AS "reactor_agent_id", s."kind", s."emoji", s."created_at" FROM "agent_message_reaction" s',
		'SELECT "reaction_message_of_chat"(s."inbox_message_id", s."agent_id", s."message_id") AS "message_id", s."reactor_user_id" AS "reactor_user_id", CASE WHEN s."reactor_user_id" IS NULL THEN s."agent_id" END AS "reactor_agent_id", s."kind", s."emoji", s."created_at" FROM "manager_chat_reaction" s',
		'SELECT s."comment_id" AS "message_id", s."user_id" AS "reactor_user_id", NULL::uuid AS "reactor_agent_id", s."kind", s."emoji", s."created_at" FROM "description_comment_reaction" s'
	];
	v_missing constant text := 'FROM (%s) x WHERE x."message_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "reaction" r WHERE r."message_id" = x."message_id" AND r."kind" = x."kind" AND r."reactor_user_id" IS NOT DISTINCT FROM x."reactor_user_id" AND r."reactor_agent_id" IS NOT DISTINCT FROM x."reactor_agent_id")';
	v_source text;
	v_copied bigint;
	v_left bigint;
	v_deadline timestamptz;
BEGIN
	FOREACH v_source IN ARRAY v_sources LOOP
		v_deadline := clock_timestamp() + interval '2 minutes';
		LOOP
			v_copied := 0;
			BEGIN
				EXECUTE format('WITH batch AS MATERIALIZED (SELECT x.* ' || v_missing || ' LIMIT 5000 FOR SHARE OF x SKIP LOCKED) SELECT count("reaction_give"(b."message_id", b."reactor_user_id", b."reactor_agent_id", b."kind", b."emoji", b."created_at")) FROM batch b', v_source) INTO v_copied;
			EXCEPTION WHEN lock_not_available THEN
				NULL;
			END;
			COMMIT;
			IF v_copied > 0 THEN
				v_deadline := clock_timestamp() + interval '2 minutes';
				CONTINUE;
			END IF;
			EXECUTE format('SELECT count(*) ' || v_missing, v_source) INTO v_left;
			EXIT WHEN v_left = 0;
			IF clock_timestamp() > v_deadline THEN
				RAISE EXCEPTION '% reactions could not be copied: %', v_left, v_source;
			END IF;
			COMMIT;
			PERFORM pg_sleep(1);
		END LOOP;
	END LOOP;
END
$$;
--> statement-breakpoint
RESET lock_timeout;
--> statement-breakpoint
ANALYZE "reaction";
