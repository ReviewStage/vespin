DROP TRIGGER IF EXISTS "app_sync_update" ON "shortlist_item";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "shortlist_item";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "shortlist_item_manager";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "shortlist_item_manager";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "shortlist_item_link";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "shortlist_item_link";
--> statement-breakpoint
CREATE TABLE "shortlist_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"title" text NOT NULL,
	"note" text,
	"state" text DEFAULT 'active' NOT NULL,
	"position" text,
	"created_by_user_id" text,
	"created_by_agent_id" uuid,
	"updated_by_user_id" text,
	"updated_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shortlist_item_state" CHECK ("state" in ('active', 'queued'))
);
--> statement-breakpoint
CREATE TABLE "shortlist_item_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"shortlist_item_id" uuid NOT NULL,
	"subject_kind" text NOT NULL,
	"task_id" uuid,
	"agent_id" uuid,
	"repository" text,
	"pull_request_number" integer,
	"inbox_message_id" uuid,
	"position" text,
	CONSTRAINT "shortlist_item_link_kind" CHECK ("subject_kind" in ('task', 'agent', 'pull_request', 'thread')),
	CONSTRAINT "shortlist_item_link_subject" CHECK (num_nonnulls("task_id", "agent_id", "pull_request_number", "inbox_message_id") = 1 and ("repository" is null) = ("pull_request_number" is null) and "repository" = lower("repository") and ("subject_kind" = 'task') = ("task_id" is not null) and ("subject_kind" = 'agent') = ("agent_id" is not null) and ("subject_kind" = 'pull_request') = ("pull_request_number" is not null) and ("subject_kind" = 'thread') = ("inbox_message_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "shortlist_item_manager" (
	"shortlist_item_id" uuid,
	"manager_agent_id" uuid,
	CONSTRAINT "shortlist_item_manager_pkey" PRIMARY KEY("shortlist_item_id","manager_agent_id")
);
--> statement-breakpoint
CREATE INDEX "shortlist_item_organization" ON "shortlist_item" ("organization_id");--> statement-breakpoint
CREATE INDEX "shortlist_item_link_item" ON "shortlist_item_link" ("shortlist_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shortlist_item_link_task" ON "shortlist_item_link" ("task_id","shortlist_item_id") WHERE "task_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "shortlist_item_link_agent" ON "shortlist_item_link" ("agent_id","shortlist_item_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "shortlist_item_link_pull_request" ON "shortlist_item_link" ("repository","pull_request_number","shortlist_item_id") WHERE "pull_request_number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "shortlist_item_link_message" ON "shortlist_item_link" ("inbox_message_id","shortlist_item_id") WHERE "inbox_message_id" is not null;--> statement-breakpoint
CREATE INDEX "shortlist_item_manager_agent" ON "shortlist_item_manager" ("manager_agent_id");--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_created_by_agent_id_agent_id_fkey" FOREIGN KEY ("created_by_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_updated_by_user_id_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_updated_by_agent_id_agent_id_fkey" FOREIGN KEY ("updated_by_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "shortlist_item_link" ADD CONSTRAINT "shortlist_item_link_shortlist_item_id_shortlist_item_id_fkey" FOREIGN KEY ("shortlist_item_id") REFERENCES "shortlist_item"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "shortlist_item_link" ADD CONSTRAINT "shortlist_item_link_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "shortlist_item_link" ADD CONSTRAINT "shortlist_item_link_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "shortlist_item_link" ADD CONSTRAINT "shortlist_item_link_inbox_message_id_inbox_message_id_fkey" FOREIGN KEY ("inbox_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "shortlist_item_manager" ADD CONSTRAINT "shortlist_item_manager_shortlist_item_id_shortlist_item_id_fkey" FOREIGN KEY ("shortlist_item_id") REFERENCES "shortlist_item"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "shortlist_item_manager" ADD CONSTRAINT "shortlist_item_manager_manager_agent_id_agent_id_fkey" FOREIGN KEY ("manager_agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_shortlist_item"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'shortlist_item',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "shortlist_item" FOR EACH ROW EXECUTE FUNCTION "app_sync_shortlist_item"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "shortlist_item" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."note" IS DISTINCT FROM NEW."note" OR OLD."state" IS DISTINCT FROM NEW."state" OR OLD."position" IS DISTINCT FROM NEW."position" OR OLD."created_by_user_id" IS DISTINCT FROM NEW."created_by_user_id" OR OLD."created_by_agent_id" IS DISTINCT FROM NEW."created_by_agent_id" OR OLD."updated_by_user_id" IS DISTINCT FROM NEW."updated_by_user_id" OR OLD."updated_by_agent_id" IS DISTINCT FROM NEW."updated_by_agent_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_shortlist_item"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_shortlist_item_manager"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "shortlist_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "shortlist_item"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "shortlist_item"."id" = OLD."shortlist_item_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "shortlist_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "shortlist_item"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "shortlist_item"."id" = NEW."shortlist_item_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('shortlist_item_id', OLD."shortlist_item_id", 'manager_agent_id', OLD."manager_agent_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('shortlist_item_id', NEW."shortlist_item_id", 'manager_agent_id', NEW."manager_agent_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'shortlist_item_manager',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "shortlist_item_manager" FOR EACH ROW EXECUTE FUNCTION "app_sync_shortlist_item_manager"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "shortlist_item_manager" FOR EACH ROW WHEN (OLD."shortlist_item_id" IS DISTINCT FROM NEW."shortlist_item_id" OR OLD."manager_agent_id" IS DISTINCT FROM NEW."manager_agent_id") EXECUTE FUNCTION "app_sync_shortlist_item_manager"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_shortlist_item_link"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "shortlist_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "shortlist_item"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "shortlist_item"."id" = OLD."shortlist_item_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "shortlist_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "shortlist_item"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "shortlist_item"."id" = NEW."shortlist_item_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'shortlist_item_link',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "shortlist_item_link" FOR EACH ROW EXECUTE FUNCTION "app_sync_shortlist_item_link"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "shortlist_item_link" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."shortlist_item_id" IS DISTINCT FROM NEW."shortlist_item_id" OR OLD."subject_kind" IS DISTINCT FROM NEW."subject_kind" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."pull_request_number" IS DISTINCT FROM NEW."pull_request_number" OR OLD."inbox_message_id" IS DISTINCT FROM NEW."inbox_message_id" OR OLD."position" IS DISTINCT FROM NEW."position") EXECUTE FUNCTION "app_sync_shortlist_item_link"();
