DROP TRIGGER IF EXISTS "app_sync_update" ON "manager_chat_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "manager_chat_pin";
--> statement-breakpoint
CREATE TABLE "manager_chat_pin" (
	"agent_id" uuid,
	"message_id" text,
	"pinned_by_kind" text NOT NULL,
	"pinned_by_user_id" text,
	"pinned_at" timestamp with time zone NOT NULL,
	CONSTRAINT "manager_chat_pin_pkey" PRIMARY KEY("agent_id","message_id"),
	CONSTRAINT "manager_chat_pin_pinner" CHECK ("pinned_by_kind" in ('person', 'agent') and ("pinned_by_kind" = 'person' or "pinned_by_user_id" is null))
);
--> statement-breakpoint
CREATE INDEX "manager_chat_pin_newest" ON "manager_chat_pin" ("agent_id","pinned_at");--> statement-breakpoint
CREATE INDEX "manager_chat_pin_user" ON "manager_chat_pin" ("pinned_by_user_id") WHERE "pinned_by_user_id" is not null;--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD CONSTRAINT "manager_chat_pin_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD CONSTRAINT "manager_chat_pin_pinned_by_user_id_user_id_fkey" FOREIGN KEY ("pinned_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "manager_chat_pin" ADD CONSTRAINT "manager_chat_pin_message" FOREIGN KEY ("agent_id","message_id") REFERENCES "inbox_message"("agent_id","chat_id") ON DELETE CASCADE;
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
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = OLD."agent_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = NEW."agent_id"
		), '[]');
	END IF;
	IF TG_OP <> 'UPDATE' THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', OLD."agent_id", 'message_id', OLD."message_id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('agent_id', NEW."agent_id", 'message_id', NEW."message_id"));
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "manager_chat_pin" FOR EACH ROW WHEN (OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."pinned_by_kind" IS DISTINCT FROM NEW."pinned_by_kind" OR OLD."pinned_by_user_id" IS DISTINCT FROM NEW."pinned_by_user_id" OR OLD."pinned_at" IS DISTINCT FROM NEW."pinned_at") EXECUTE FUNCTION "app_sync_manager_chat_pin"();
