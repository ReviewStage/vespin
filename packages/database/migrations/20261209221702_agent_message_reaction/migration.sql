DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_message_reaction";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_message_reaction";
--> statement-breakpoint
CREATE TABLE "agent_message_reaction" (
	"sender_agent_id" uuid,
	"line_id" text,
	"reactor_agent_id" uuid,
	"kind" text,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_message_reaction_pkey" PRIMARY KEY("sender_agent_id","line_id","reactor_agent_id","kind"),
	CONSTRAINT "agent_message_reaction_kind" CHECK ("kind" <> '' and "emoji" <> '')
);
--> statement-breakpoint
CREATE INDEX "agent_message_reaction_reactor" ON "agent_message_reaction" ("reactor_agent_id");--> statement-breakpoint
ALTER TABLE "agent_message_reaction" ADD CONSTRAINT "agent_message_reaction_sender_agent_id_agent_id_fkey" FOREIGN KEY ("sender_agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_message_reaction" ADD CONSTRAINT "agent_message_reaction_reactor_agent_id_agent_id_fkey" FOREIGN KEY ("reactor_agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_agent_message_reaction"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', OLD."sender_agent_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."sender_agent_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "agent_message_reaction" FOR EACH ROW EXECUTE FUNCTION "app_sync_agent_message_reaction"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "agent_message_reaction" FOR EACH ROW WHEN (OLD."sender_agent_id" IS DISTINCT FROM NEW."sender_agent_id" OR OLD."line_id" IS DISTINCT FROM NEW."line_id" OR OLD."reactor_agent_id" IS DISTINCT FROM NEW."reactor_agent_id" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."emoji" IS DISTINCT FROM NEW."emoji" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_agent_message_reaction"();
