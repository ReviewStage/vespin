DROP TRIGGER IF EXISTS "app_sync_update" ON "inbox_ranking";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "inbox_ranking";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "inbox_rank";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "inbox_rank";
--> statement-breakpoint
CREATE TABLE "inbox_rank" (
	"ranking_id" uuid,
	"user_id" text NOT NULL,
	"item_id" uuid,
	"position" integer NOT NULL,
	"tier" text NOT NULL,
	"reason" text NOT NULL,
	"why" text,
	"bundle" text,
	CONSTRAINT "inbox_rank_pkey" PRIMARY KEY("ranking_id","item_id"),
	CONSTRAINT "inbox_rank_position" CHECK ("position" >= 0),
	CONSTRAINT "inbox_rank_tier" CHECK ("tier" in ('now', 'next', 'later')),
	CONSTRAINT "inbox_rank_reason" CHECK (char_length("reason") between 1 and 48),
	CONSTRAINT "inbox_rank_why" CHECK ("why" is null or char_length("why") between 1 and 200),
	CONSTRAINT "inbox_rank_bundle" CHECK ("bundle" is null or char_length("bundle") between 1 and 40)
);
--> statement-breakpoint
CREATE TABLE "inbox_ranking" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"agent_id" uuid NOT NULL,
	"ranked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "inbox_rank_item" ON "inbox_rank" ("item_id");--> statement-breakpoint
CREATE INDEX "inbox_rank_user" ON "inbox_rank" ("user_id");--> statement-breakpoint
CREATE INDEX "inbox_ranking_current" ON "inbox_ranking" ("user_id","agent_id","ranked_at");--> statement-breakpoint
ALTER TABLE "inbox_rank" ADD CONSTRAINT "inbox_rank_ranking_id_inbox_ranking_id_fkey" FOREIGN KEY ("ranking_id") REFERENCES "inbox_ranking"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_rank" ADD CONSTRAINT "inbox_rank_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_rank" ADD CONSTRAINT "inbox_rank_item_id_inbox_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inbox_item"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_ranking" ADD CONSTRAINT "inbox_ranking_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_ranking" ADD CONSTRAINT "inbox_ranking_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_inbox_ranking"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'inbox_ranking',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "inbox_ranking" FOR EACH ROW EXECUTE FUNCTION "app_sync_inbox_ranking"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "inbox_ranking" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."ranked_at" IS DISTINCT FROM NEW."ranked_at") EXECUTE FUNCTION "app_sync_inbox_ranking"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_inbox_rank"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('ranking_id', OLD."ranking_id", 'item_id', OLD."item_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('ranking_id', NEW."ranking_id", 'item_id', NEW."item_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'inbox_rank',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "inbox_rank" FOR EACH ROW EXECUTE FUNCTION "app_sync_inbox_rank"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "inbox_rank" FOR EACH ROW WHEN (OLD."ranking_id" IS DISTINCT FROM NEW."ranking_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."position" IS DISTINCT FROM NEW."position" OR OLD."tier" IS DISTINCT FROM NEW."tier" OR OLD."reason" IS DISTINCT FROM NEW."reason" OR OLD."why" IS DISTINCT FROM NEW."why" OR OLD."bundle" IS DISTINCT FROM NEW."bundle") EXECUTE FUNCTION "app_sync_inbox_rank"();
