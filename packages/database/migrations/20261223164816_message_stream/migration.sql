DROP TRIGGER IF EXISTS "app_sync_update" ON "message_stream";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "message_stream";
--> statement-breakpoint
CREATE TABLE "message_stream" (
	"message_id" uuid PRIMARY KEY,
	"conversation_id" uuid NOT NULL,
	"parts" jsonb NOT NULL,
	"revision" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_stream" SET (fillfactor = 50);--> statement-breakpoint
CREATE INDEX "message_stream_conversation" ON "message_stream" ("conversation_id");--> statement-breakpoint
ALTER TABLE "message_stream" ADD CONSTRAINT "message_stream_message_id_messages_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_message_stream"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('conversation', OLD."conversation_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('conversation', NEW."conversation_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "message_stream" FOR EACH ROW EXECUTE FUNCTION "app_sync_message_stream"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "message_stream" FOR EACH ROW WHEN (OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."parts" IS DISTINCT FROM NEW."parts" OR OLD."revision" IS DISTINCT FROM NEW."revision" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_message_stream"();
