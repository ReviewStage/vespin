DROP TRIGGER IF EXISTS "app_sync_update" ON "description_comment_reaction";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "description_comment_reaction";
--> statement-breakpoint
CREATE TABLE "description_comment_reaction" (
	"comment_id" uuid,
	"thread_id" uuid NOT NULL,
	"user_id" text,
	"kind" text,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "description_comment_reaction_pkey" PRIMARY KEY("comment_id","user_id","kind"),
	CONSTRAINT "description_comment_reaction_kind" CHECK ("kind" <> '' and "emoji" <> '')
);
--> statement-breakpoint
CREATE INDEX "description_comment_reaction_thread" ON "description_comment_reaction" ("thread_id");--> statement-breakpoint
CREATE INDEX "description_comment_reaction_user" ON "description_comment_reaction" ("user_id");--> statement-breakpoint
ALTER TABLE "description_comment_reaction" ADD CONSTRAINT "description_comment_reaction_DPoVIvRTNe1B_fkey" FOREIGN KEY ("comment_id") REFERENCES "description_comment"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "description_comment_reaction" ADD CONSTRAINT "description_comment_reaction_iV2IgOcM9hkj_fkey" FOREIGN KEY ("thread_id") REFERENCES "description_comment_thread"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "description_comment_reaction" ADD CONSTRAINT "description_comment_reaction_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_description_comment_reaction"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "description_comment_thread"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "description_comment_thread"."task_id"::text)), (jsonb_build_array('attachment', "description_comment_thread"."attachment_id"::text)), (jsonb_build_array('page', "description_comment_thread"."page_id"::text))) AS "sync_lookup"("topic")
			WHERE "description_comment_thread"."id" = OLD."thread_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "description_comment_thread"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "description_comment_thread"."task_id"::text)), (jsonb_build_array('attachment', "description_comment_thread"."attachment_id"::text)), (jsonb_build_array('page', "description_comment_thread"."page_id"::text))) AS "sync_lookup"("topic")
			WHERE "description_comment_thread"."id" = NEW."thread_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('comment_id', OLD."comment_id", 'user_id', OLD."user_id", 'kind', OLD."kind"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('comment_id', NEW."comment_id", 'user_id', NEW."user_id", 'kind', NEW."kind"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'description_comment_reaction',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "description_comment_reaction" FOR EACH ROW EXECUTE FUNCTION "app_sync_description_comment_reaction"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "description_comment_reaction" FOR EACH ROW WHEN (OLD."comment_id" IS DISTINCT FROM NEW."comment_id" OR OLD."thread_id" IS DISTINCT FROM NEW."thread_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."emoji" IS DISTINCT FROM NEW."emoji" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_description_comment_reaction"();
