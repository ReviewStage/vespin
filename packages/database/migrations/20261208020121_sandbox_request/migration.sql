DROP TRIGGER IF EXISTS "app_sync_update" ON "sandbox_request";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "sandbox_request";
--> statement-breakpoint
CREATE TABLE "sandbox_request" (
	"id" uuid PRIMARY KEY,
	"user_id" text NOT NULL,
	"device_id" uuid NOT NULL,
	"sandbox_name" text NOT NULL,
	"kind" text NOT NULL,
	"sealed_args" text NOT NULL,
	"sealed_outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "sandbox_request_device_waiting" ON "sandbox_request" ("device_id","created_at") WHERE "claimed_at" is null;--> statement-breakpoint
CREATE INDEX "sandbox_request_user_created" ON "sandbox_request" ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "sandbox_request" ADD CONSTRAINT "sandbox_request_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sandbox_request" ADD CONSTRAINT "sandbox_request_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_sandbox_request"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('device', OLD."device_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('device', NEW."device_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "sandbox_request" FOR EACH ROW EXECUTE FUNCTION "app_sync_sandbox_request"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "sandbox_request" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."sandbox_name" IS DISTINCT FROM NEW."sandbox_name" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."sealed_outcome" IS DISTINCT FROM NEW."sealed_outcome" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."claimed_at" IS DISTINCT FROM NEW."claimed_at" OR OLD."answered_at" IS DISTINCT FROM NEW."answered_at") EXECUTE FUNCTION "app_sync_sandbox_request"();
