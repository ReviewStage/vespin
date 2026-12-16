DROP TRIGGER IF EXISTS "app_sync_update" ON "composer_draft";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "composer_draft";
--> statement-breakpoint
CREATE TABLE "composer_draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"place_key" text NOT NULL,
	"place" jsonb NOT NULL,
	"text" text NOT NULL,
	"choices" jsonb,
	"values" jsonb,
	"steps" jsonb,
	"press" text,
	"revision" integer,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "composer_draft_user_organization_place_key" UNIQUE("user_id","organization_id","place_key"),
	CONSTRAINT "composer_draft_place_key" CHECK (char_length("place_key") between 1 and 256),
	CONSTRAINT "composer_draft_text" CHECK (char_length("text") <= 64000),
	CONSTRAINT "composer_draft_press" CHECK ("press" is null or "press" in ('chose', 'approved', 'declined', 'answered', 'done', 'not-done', 'submitted', 'acknowledged')),
	CONSTRAINT "composer_draft_revision" CHECK ("revision" is null or "revision" >= 0)
);
--> statement-breakpoint
CREATE INDEX "composer_draft_user_organization" ON "composer_draft" ("user_id","organization_id");--> statement-breakpoint
CREATE INDEX "composer_draft_organization" ON "composer_draft" ("organization_id");--> statement-breakpoint
ALTER TABLE "composer_draft" ADD CONSTRAINT "composer_draft_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "composer_draft" ADD CONSTRAINT "composer_draft_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_composer_draft"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'composer_draft',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "composer_draft" FOR EACH ROW EXECUTE FUNCTION "app_sync_composer_draft"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "composer_draft" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."place_key" IS DISTINCT FROM NEW."place_key" OR OLD."place" IS DISTINCT FROM NEW."place" OR OLD."text" IS DISTINCT FROM NEW."text" OR OLD."choices" IS DISTINCT FROM NEW."choices" OR OLD."values" IS DISTINCT FROM NEW."values" OR OLD."steps" IS DISTINCT FROM NEW."steps" OR OLD."press" IS DISTINCT FROM NEW."press" OR OLD."revision" IS DISTINCT FROM NEW."revision" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_composer_draft"();
