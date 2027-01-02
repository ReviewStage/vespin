CREATE OR REPLACE FUNCTION "app_sync_read_state"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		IF OLD."target_kind" = 'task' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-task-read', OLD."user_id"::text));
		END IF;
		IF OLD."target_kind" = 'agent' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-task-read', OLD."user_id"::text));
		END IF;
		IF OLD."target_kind" = 'manager_chat_thread' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-thread-read', OLD."user_id"::text));
		END IF;
		IF OLD."target_kind" = 'comment_thread' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-comment-read', OLD."user_id"::text));
		END IF;
		IF OLD."target_kind" = 'inbox_item' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-inbox', OLD."user_id"::text));
		END IF;
		IF OLD."target_kind" = 'inbox_item' THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
				WHERE "inbox_item"."id" = OLD."target_id"::uuid
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		IF NEW."target_kind" = 'task' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-task-read', NEW."user_id"::text));
		END IF;
		IF NEW."target_kind" = 'agent' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-task-read', NEW."user_id"::text));
		END IF;
		IF NEW."target_kind" = 'manager_chat_thread' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-thread-read', NEW."user_id"::text));
		END IF;
		IF NEW."target_kind" = 'comment_thread' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-comment-read', NEW."user_id"::text));
		END IF;
		IF NEW."target_kind" = 'inbox_item' THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-inbox', NEW."user_id"::text));
		END IF;
		IF NEW."target_kind" = 'inbox_item' THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
				WHERE "inbox_item"."id" = NEW."target_id"::uuid
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', OLD."user_id", 'target_kind', OLD."target_kind", 'target_id', OLD."target_id", 'scope_id', OLD."scope_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', NEW."user_id", 'target_kind', NEW."target_kind", 'target_id', NEW."target_id", 'scope_id', NEW."scope_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'read_state',
		(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
		coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
