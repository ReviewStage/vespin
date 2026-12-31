-- no-transaction
-- Copies the rows written before the "message_mirror_*" triggers into "thread" and "message", committing each batch.
-- A batch holds its source rows FOR UPDATE, which also holds off a new edit version of one, so no live write can land
-- between their read and their copy. It passes over rows a live write holds, and the next pass takes those.
-- lock_timeout is under deadlock_timeout (1 s), so where the two would deadlock it is the batch that gives way.
-- Run again, it copies only what is still missing.
SET lock_timeout = '500ms';
--> statement-breakpoint
DO $$
DECLARE
	v_sources constant text[] := ARRAY[
		['description_comment_thread', 'thread', 'thread_from_description_comment'],
		['description_comment', 'message', 'message_from_description_comment'],
		['inbox_message', 'message', 'message_from_inbox'],
		['messages', 'message', 'message_from_transcript']
	];
	v_source text[];
	v_after uuid;
	v_ids uuid[];
	v_copied bigint;
	v_missing bigint;
	v_deadline timestamptz;
BEGIN
	FOREACH v_source SLICE 1 IN ARRAY v_sources LOOP
		v_deadline := clock_timestamp() + interval '2 minutes';
		LOOP
			v_after := '00000000-0000-0000-0000-000000000000';
			v_copied := 0;
			LOOP
				EXECUTE format('SELECT array_agg(b."id" ORDER BY b."id") FROM (SELECT s."id" FROM %I s WHERE s."id" > $1 AND NOT EXISTS (SELECT 1 FROM %I t WHERE t."id" = s."id") ORDER BY s."id" LIMIT 1000 FOR UPDATE OF s SKIP LOCKED) b', v_source[1], v_source[2]) INTO v_ids USING v_after;
				EXIT WHEN v_ids IS NULL;
				BEGIN
					EXECUTE format('SELECT %I($1)', v_source[3]) USING v_ids;
					v_copied := v_copied + cardinality(v_ids);
				EXCEPTION WHEN lock_not_available THEN
					NULL;
				END;
				v_after := v_ids[cardinality(v_ids)];
				COMMIT;
			END LOOP;
			EXECUTE format('SELECT count(*) FROM %I s WHERE NOT EXISTS (SELECT 1 FROM %I t WHERE t."id" = s."id")', v_source[1], v_source[2]) INTO v_missing;
			EXIT WHEN v_missing = 0;
			IF v_copied > 0 THEN
				v_deadline := clock_timestamp() + interval '2 minutes';
			ELSIF clock_timestamp() > v_deadline THEN
				RAISE EXCEPTION '% rows of % could not be copied', v_missing, v_source[1];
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
ANALYZE "thread", "message";
