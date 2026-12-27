DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_milestone";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_milestone";
--> statement-breakpoint
CREATE TABLE "agent_milestone" (
	"seq" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "agent_milestone_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"agent_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"repository" text NOT NULL,
	"number" integer NOT NULL,
	"failed_checks" text[],
	"by" text,
	"review" text,
	"review_id" bigint,
	CONSTRAINT "agent_milestone_review" UNIQUE("agent_id","review_id")
);
--> statement-breakpoint
CREATE INDEX "agent_milestone_agent" ON "agent_milestone" ("agent_id","at","seq");--> statement-breakpoint
ALTER TABLE "agent_milestone" ADD CONSTRAINT "agent_milestone_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
INSERT INTO "agent_milestone" ("agent_id", "kind", "at", "repository", "number")
SELECT "agent_id", 'pull-request-opened', "created_at", "repository", "number" FROM "agent_pull_request"
UNION ALL
SELECT "agent_id", 'merged', greatest("created_at", to_timestamp(("pull_request" ->> 'mergedAt')::double precision / 1000)), "repository", "number" FROM "agent_pull_request" WHERE "state" = 'merged' AND "pull_request" ->> 'mergedAt' IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_agent_milestone"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "agent"."task_id"::text)), (jsonb_build_array('workspace', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = OLD."agent_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "agent"."task_id"::text)), (jsonb_build_array('workspace', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "agent"."id" = NEW."agent_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('seq', OLD."seq"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('seq', NEW."seq"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'agent_milestone',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "agent_milestone" FOR EACH ROW EXECUTE FUNCTION "app_sync_agent_milestone"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "agent_milestone" FOR EACH ROW WHEN (OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."at" IS DISTINCT FROM NEW."at" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."number" IS DISTINCT FROM NEW."number" OR OLD."failed_checks" IS DISTINCT FROM NEW."failed_checks" OR OLD."by" IS DISTINCT FROM NEW."by" OR OLD."review" IS DISTINCT FROM NEW."review" OR OLD."review_id" IS DISTINCT FROM NEW."review_id") EXECUTE FUNCTION "app_sync_agent_milestone"();
