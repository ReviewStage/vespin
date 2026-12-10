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
			LOCK TABLE "manager_chat_reaction", "manager_chat_pin" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "inbox_message" IN SHARE ROW EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "manager_chat_reaction";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "manager_chat_reaction";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "manager_chat_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "manager_chat_pin";
--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD COLUMN "id" uuid DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD COLUMN "inbox_message_id" uuid;--> statement-breakpoint
ALTER TABLE "manager_chat_reaction" ADD COLUMN "inbox_message_id" uuid;--> statement-breakpoint
ALTER TABLE "manager_chat_pin" DROP CONSTRAINT "manager_chat_pin_pkey";--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ALTER COLUMN "message_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "manager_chat_reaction" ALTER COLUMN "message_id" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "manager_chat_pin_chat_message" ON "manager_chat_pin" ("agent_id","message_id") WHERE "message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "manager_chat_pin_inbox_message" ON "manager_chat_pin" ("inbox_message_id") WHERE "inbox_message_id" is not null;--> statement-breakpoint
CREATE INDEX "manager_chat_reaction_of_inbox_message" ON "manager_chat_reaction" ("inbox_message_id") WHERE "inbox_message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "manager_chat_reaction_message_member" ON "manager_chat_reaction" ("inbox_message_id","kind","reactor_user_id") WHERE "inbox_message_id" is not null and "reactor_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "manager_chat_reaction_message_manager" ON "manager_chat_reaction" ("inbox_message_id","kind") WHERE "inbox_message_id" is not null and "reactor_user_id" is null;--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD CONSTRAINT "manager_chat_pin_inbox_message_id_inbox_message_id_fkey" FOREIGN KEY ("inbox_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "manager_chat_reaction" ADD CONSTRAINT "manager_chat_reaction_inbox_message_id_inbox_message_id_fkey" FOREIGN KEY ("inbox_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD CONSTRAINT "manager_chat_pin_target" CHECK ("message_id" is not null or "inbox_message_id" is not null);--> statement-breakpoint
ALTER TABLE "manager_chat_reaction" ADD CONSTRAINT "manager_chat_reaction_target" CHECK ("message_id" is not null or "inbox_message_id" is not null);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_manager_chat_reaction"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."agent_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = OLD."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = NEW."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'UPDATE' THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', OLD."agent_id", 'message_id', OLD."message_id", 'inbox_message_id', OLD."inbox_message_id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', NEW."agent_id", 'message_id', NEW."message_id", 'inbox_message_id', NEW."inbox_message_id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'manager_chat_reaction',
			(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
			coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
--> statement-breakpoint
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "manager_chat_reaction" FOR EACH ROW EXECUTE FUNCTION "app_sync_manager_chat_reaction"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "manager_chat_reaction" FOR EACH ROW WHEN (OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."inbox_message_id" IS DISTINCT FROM NEW."inbox_message_id" OR OLD."reactor_kind" IS DISTINCT FROM NEW."reactor_kind" OR OLD."reactor_user_id" IS DISTINCT FROM NEW."reactor_user_id" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."emoji" IS DISTINCT FROM NEW."emoji" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_manager_chat_reaction"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_manager_chat_pin"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."agent_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."pinned_by_user_id" IS DISTINCT FROM NEW."pinned_by_user_id" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = OLD."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."pinned_by_user_id" IS DISTINCT FROM NEW."pinned_by_user_id" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = NEW."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'UPDATE' THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', OLD."agent_id", 'message_id', OLD."message_id", 'inbox_message_id', OLD."inbox_message_id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', NEW."agent_id", 'message_id', NEW."message_id", 'inbox_message_id', NEW."inbox_message_id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'manager_chat_pin',
			(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
			coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
--> statement-breakpoint
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "manager_chat_pin" FOR EACH ROW EXECUTE FUNCTION "app_sync_manager_chat_pin"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "manager_chat_pin" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."inbox_message_id" IS DISTINCT FROM NEW."inbox_message_id" OR OLD."pinned_by_kind" IS DISTINCT FROM NEW."pinned_by_kind" OR OLD."pinned_by_user_id" IS DISTINCT FROM NEW."pinned_by_user_id" OR OLD."pinned_at" IS DISTINCT FROM NEW."pinned_at") EXECUTE FUNCTION "app_sync_manager_chat_pin"();
