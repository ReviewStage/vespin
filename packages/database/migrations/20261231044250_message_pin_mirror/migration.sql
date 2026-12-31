-- Copies each pin and unpin the release still serving writes to "manager_chat_pin" onto its "message" row, in the
-- same transaction, and the pins from before this migration once. This release writes both. The trigger and its
-- function go with "manager_chat_pin".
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
			LOCK TABLE "manager_chat_pin" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "message" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "message";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "message";
--> statement-breakpoint
CREATE FUNCTION "message_pin_target"(p_pin "manager_chat_pin") RETURNS uuid LANGUAGE sql STABLE AS $mirror$
	SELECT coalesce(p_pin."inbox_message_id", (SELECT i."id" FROM "inbox_message" i WHERE i."agent_id" = p_pin."agent_id" AND i."chat_id" = p_pin."message_id"));
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_pin"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		UPDATE "message" SET "pinned_at" = NULL, "pinned_by_user_id" = NULL, "pinned_by_agent_id" = NULL
		WHERE "id" = "message_pin_target"(OLD) AND "pinned_at" IS NOT NULL;
	ELSE
		UPDATE "message" SET
			"pinned_at" = NEW."pinned_at",
			"pinned_by_user_id" = NEW."pinned_by_user_id",
			"pinned_by_agent_id" = CASE NEW."pinned_by_kind" WHEN 'agent' THEN NEW."agent_id" END
		WHERE "id" = "message_pin_target"(NEW) AND "pinned_at" IS NULL;
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "manager_chat_pin" FOR EACH ROW EXECUTE FUNCTION "message_mirror_pin"();
--> statement-breakpoint
UPDATE "message" m SET
	"pinned_at" = p."pinned_at",
	"pinned_by_user_id" = p."pinned_by_user_id",
	"pinned_by_agent_id" = CASE p."pinned_by_kind" WHEN 'agent' THEN p."agent_id" END
FROM "manager_chat_pin" p
WHERE m."id" = "message_pin_target"(p);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_message"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('agent', "agent"."id"::text)), (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = (SELECT "thread"."agent_id" FROM "thread" WHERE "thread"."id" = OLD."thread_id")
		), '[]');
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('agent', "agent"."id"::text)), (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = (SELECT "inbox_item"."agent_id" FROM "inbox_item" WHERE "inbox_item"."id" = OLD."inbox_item_id")
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('agent', "agent"."id"::text)), (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = (SELECT "thread"."agent_id" FROM "thread" WHERE "thread"."id" = NEW."thread_id")
		), '[]');
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('agent', "agent"."id"::text)), (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = (SELECT "inbox_item"."agent_id" FROM "inbox_item" WHERE "inbox_item"."id" = NEW."inbox_item_id")
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id", 'chat_id', OLD."chat_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id", 'chat_id', NEW."chat_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'message',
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
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "message" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."thread_id" IS DISTINCT FROM NEW."thread_id" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."inbox_item_id" IS DISTINCT FROM NEW."inbox_item_id" OR OLD."pinned_at" IS DISTINCT FROM NEW."pinned_at" OR OLD."pinned_by_user_id" IS DISTINCT FROM NEW."pinned_by_user_id" OR OLD."pinned_by_agent_id" IS DISTINCT FROM NEW."pinned_by_agent_id") EXECUTE FUNCTION "app_sync_message"();
