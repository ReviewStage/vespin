DROP TRIGGER IF EXISTS "app_sync_update" ON "inbox_message";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "inbox_message";
--> statement-breakpoint
ALTER TABLE "inbox_message" ADD COLUMN "thread_summary" jsonb;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "inbox_thread_summary"("root_agent_id" uuid, "root_id" text) RETURNS jsonb LANGUAGE sql STABLE AS $summary$
	WITH "reply" AS (
		SELECT
			"m"."chat_id" AS "id",
			"m"."seq",
			"m"."created_at",
			CASE "m"."author" WHEN 'member' THEN 'person' ELSE 'agent' END AS "kind",
			"m"."user_id",
			"m"."author_name",
			NOT ("m"."item_id" IS NOT NULL AND ("m"."answers" IS NOT NULL OR EXISTS (
				SELECT 1 FROM "inbox_item" "i" WHERE "i"."id" = "m"."item_id" AND "i"."answer_key" = "m"."client_key"
			))) AS "said",
			EXISTS (
				SELECT 1 FROM "inbox_item" "i" WHERE "i"."agent_id" = "m"."agent_id" AND "i"."key" = "m"."chat_id"
			) AS "asked"
		FROM "inbox_message" "m"
		WHERE "m"."agent_id" = "root_agent_id" AND "m"."thread_root" = "root_id"
	),
	"replier" AS (
		SELECT
			min("kind") AS "kind",
			min("user_id") AS "user_id",
			(array_agg("author_name" ORDER BY "seq" DESC))[1] AS "name",
			min("seq") AS "first",
			floor(extract(epoch FROM min("created_at")) * 1000)::float8 AS "first_at"
		FROM "reply"
		WHERE "said"
		GROUP BY CASE WHEN "kind" = 'agent' THEN '' ELSE coalesce("user_id", "author_name") END
	)
	SELECT CASE WHEN EXISTS (SELECT 1 FROM "reply") THEN jsonb_build_object(
		'count', (SELECT count(*) FROM "reply" WHERE "said"),
		'lastAt', (SELECT max("created_at") FROM "reply" WHERE "said"),
		'repliers', coalesce((
			SELECT jsonb_agg(jsonb_build_object('kind', "kind", 'userId', "user_id", 'name', "name", 'firstAt', "first_at") ORDER BY "first")
			FROM "replier"
		), '[]'::jsonb),
		'asked', coalesce((SELECT jsonb_agg("id" ORDER BY "seq") FROM "reply" WHERE "asked"), '[]'::jsonb)
	) END
$summary$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "inbox_thread_summary_keep"("root_agent_id" uuid, "root_id" text) RETURNS boolean LANGUAGE plpgsql AS $keep$
DECLARE
	kept jsonb;
BEGIN
	PERFORM 1 FROM "inbox_message" WHERE "agent_id" = "root_agent_id" AND "chat_id" = "root_id" FOR NO KEY UPDATE;
	IF NOT FOUND THEN
		RETURN false;
	END IF;
	kept := "inbox_thread_summary"("root_agent_id", "root_id");
	UPDATE "inbox_message" SET "thread_summary" = kept
	WHERE "agent_id" = "root_agent_id" AND "chat_id" = "root_id" AND "thread_summary" IS DISTINCT FROM kept;
	RETURN true;
END
$keep$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "inbox_thread_summary_reply"() RETURNS trigger LANGUAGE plpgsql AS $reply$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		IF OLD."thread_root" IS NOT NULL THEN
			PERFORM "inbox_thread_summary_keep"(OLD."agent_id", OLD."thread_root");
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		IF NEW."thread_root" IS NOT NULL THEN
			IF TG_OP = 'INSERT' THEN
				PERFORM "inbox_thread_summary_keep"(NEW."agent_id", NEW."thread_root");
			ELSIF (OLD."agent_id", OLD."thread_root") IS DISTINCT FROM (NEW."agent_id", NEW."thread_root") THEN
				PERFORM "inbox_thread_summary_keep"(NEW."agent_id", NEW."thread_root");
			END IF;
		END IF;
	END IF;
	RETURN NULL;
END
$reply$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "inbox_thread_summary_ask"() RETURNS trigger LANGUAGE plpgsql AS $ask$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		PERFORM "inbox_thread_summary_keep"("m"."agent_id", "m"."thread_root") FROM "inbox_message" "m"
		WHERE "m"."agent_id" = OLD."agent_id" AND "m"."chat_id" = OLD."key" AND "m"."thread_root" IS NOT NULL;
	END IF;
	IF TG_OP = 'INSERT' THEN
		PERFORM "inbox_thread_summary_keep"("m"."agent_id", "m"."thread_root") FROM "inbox_message" "m"
		WHERE "m"."agent_id" = NEW."agent_id" AND "m"."chat_id" = NEW."key" AND "m"."thread_root" IS NOT NULL;
	ELSIF TG_OP = 'UPDATE' THEN
		IF (OLD."agent_id", OLD."key") IS DISTINCT FROM (NEW."agent_id", NEW."key") THEN
			PERFORM "inbox_thread_summary_keep"("m"."agent_id", "m"."thread_root") FROM "inbox_message" "m"
			WHERE "m"."agent_id" = NEW."agent_id" AND "m"."chat_id" = NEW."key" AND "m"."thread_root" IS NOT NULL;
		END IF;
		IF OLD."answer_key" IS DISTINCT FROM NEW."answer_key" THEN
			PERFORM "inbox_thread_summary_keep"("settled"."agent_id", "settled"."thread_root") FROM (
				SELECT DISTINCT "m"."agent_id", "m"."thread_root" FROM "inbox_message" "m"
				WHERE "m"."item_id" = NEW."id" AND "m"."client_key" IN (OLD."answer_key", NEW."answer_key") AND "m"."thread_root" IS NOT NULL
			) "settled";
		END IF;
	END IF;
	RETURN NULL;
END
$ask$;
--> statement-breakpoint
CREATE TRIGGER "inbox_thread_summary_reply_write" AFTER INSERT ON "inbox_message" FOR EACH ROW WHEN (NEW."thread_root" IS NOT NULL) EXECUTE FUNCTION "inbox_thread_summary_reply"();
--> statement-breakpoint
CREATE TRIGGER "inbox_thread_summary_reply_delete" AFTER DELETE ON "inbox_message" FOR EACH ROW WHEN (OLD."thread_root" IS NOT NULL) EXECUTE FUNCTION "inbox_thread_summary_reply"();
--> statement-breakpoint
CREATE TRIGGER "inbox_thread_summary_reply_update" AFTER UPDATE ON "inbox_message" FOR EACH ROW WHEN ((OLD."thread_root" IS NOT NULL OR NEW."thread_root" IS NOT NULL) AND (OLD."agent_id", OLD."thread_root", OLD."chat_id", OLD."seq", OLD."item_id", OLD."answers", OLD."client_key", OLD."author", OLD."user_id", OLD."author_name", OLD."created_at") IS DISTINCT FROM (NEW."agent_id", NEW."thread_root", NEW."chat_id", NEW."seq", NEW."item_id", NEW."answers", NEW."client_key", NEW."author", NEW."user_id", NEW."author_name", NEW."created_at")) EXECUTE FUNCTION "inbox_thread_summary_reply"();
--> statement-breakpoint
CREATE TRIGGER "inbox_thread_summary_ask_write" AFTER INSERT OR DELETE ON "inbox_item" FOR EACH ROW EXECUTE FUNCTION "inbox_thread_summary_ask"();
--> statement-breakpoint
CREATE TRIGGER "inbox_thread_summary_ask_update" AFTER UPDATE ON "inbox_item" FOR EACH ROW WHEN ((OLD."agent_id", OLD."key", OLD."answer_key") IS DISTINCT FROM (NEW."agent_id", NEW."key", NEW."answer_key")) EXECUTE FUNCTION "inbox_thread_summary_ask"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_inbox_message"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
			SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
			WHERE "inbox_item"."id" = OLD."item_id"
		), '[]');
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."growing" IS DISTINCT FROM NEW."growing" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."broadcast" IS DISTINCT FROM NEW."broadcast" OR OLD."attachments" IS DISTINCT FROM NEW."attachments" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = OLD."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('agent', NEW."agent_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
			WHERE "inbox_item"."id" = NEW."item_id"
		), '[]');
		IF TG_OP <> 'UPDATE' OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."growing" IS DISTINCT FROM NEW."growing" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."broadcast" IS DISTINCT FROM NEW."broadcast" OR OLD."attachments" IS DISTINCT FROM NEW."attachments" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "agent"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-manager-chats', "agent"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "agent"."id" = NEW."agent_id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'UPDATE' OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."growing" IS DISTINCT FROM NEW."growing" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'inbox_message',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "inbox_message" FOR EACH ROW EXECUTE FUNCTION "app_sync_inbox_message"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "inbox_message" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."item_id" IS DISTINCT FROM NEW."item_id" OR OLD."author" IS DISTINCT FROM NEW."author" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."text" IS DISTINCT FROM NEW."text" OR OLD."ask" IS DISTINCT FROM NEW."ask" OR OLD."answers" IS DISTINCT FROM NEW."answers" OR OLD."addressee_id" IS DISTINCT FROM NEW."addressee_id" OR OLD."client_key" IS DISTINCT FROM NEW."client_key" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."chat_id" IS DISTINCT FROM NEW."chat_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."author_name" IS DISTINCT FROM NEW."author_name" OR OLD."attachments" IS DISTINCT FROM NEW."attachments" OR OLD."thread_root" IS DISTINCT FROM NEW."thread_root" OR OLD."broadcast" IS DISTINCT FROM NEW."broadcast" OR OLD."thread_summary" IS DISTINCT FROM NEW."thread_summary" OR OLD."turn_id" IS DISTINCT FROM NEW."turn_id" OR OLD."line_id" IS DISTINCT FROM NEW."line_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at" OR OLD."growing" IS DISTINCT FROM NEW."growing") EXECUTE FUNCTION "app_sync_inbox_message"();
