DROP TRIGGER IF EXISTS "app_sync_update" ON "thread_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "thread_read";
--> statement-breakpoint
CREATE TABLE "thread_read" (
	"user_id" text,
	"agent_id" uuid,
	"thread_kind" text,
	"thread_id" text,
	"read_through" timestamp with time zone,
	"marked_unread" boolean DEFAULT false NOT NULL,
	"remind_at" timestamp with time zone,
	"remind_through" timestamp with time zone,
	CONSTRAINT "thread_read_pkey" PRIMARY KEY("user_id","agent_id","thread_kind","thread_id"),
	CONSTRAINT "thread_read_kind" CHECK ("thread_kind" in ('manager_chat')),
	CONSTRAINT "thread_read_reminder" CHECK (("remind_at" is null) = ("remind_through" is null))
);
--> statement-breakpoint
CREATE INDEX "thread_read_agent" ON "thread_read" ("agent_id");--> statement-breakpoint
ALTER TABLE "thread_read" ADD CONSTRAINT "thread_read_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread_read" ADD CONSTRAINT "thread_read_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_thread_read"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('account-inbox', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('account-inbox', NEW."user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', OLD."user_id", 'agent_id', OLD."agent_id", 'thread_kind', OLD."thread_kind", 'thread_id', OLD."thread_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', NEW."user_id", 'agent_id', NEW."agent_id", 'thread_kind', NEW."thread_kind", 'thread_id', NEW."thread_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'thread_read',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "thread_read" FOR EACH ROW EXECUTE FUNCTION "app_sync_thread_read"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "thread_read" FOR EACH ROW WHEN (OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."thread_kind" IS DISTINCT FROM NEW."thread_kind" OR OLD."thread_id" IS DISTINCT FROM NEW."thread_id" OR OLD."read_through" IS DISTINCT FROM NEW."read_through" OR OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" OR OLD."remind_at" IS DISTINCT FROM NEW."remind_at" OR OLD."remind_through" IS DISTINCT FROM NEW."remind_through") EXECUTE FUNCTION "app_sync_thread_read"();
