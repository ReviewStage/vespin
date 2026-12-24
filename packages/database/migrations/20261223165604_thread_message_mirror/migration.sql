SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "messages", "inbox_message", "inbox_message_version", "description_comment_thread", "description_comment", "description_comment_version" IN SHARE ROW EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
CREATE FUNCTION "message_from_transcript"(p_ids uuid[]) RETURNS void LANGUAGE plpgsql SET TimeZone = 'UTC' AS $mirror$
BEGIN
	INSERT INTO "thread" ("id", "kind", "conversation_id", "organization_id", "created_at")
	SELECT c."id", 'transcript', c."id", (
		WITH RECURSIVE "up" AS (
			SELECT c."id", c."parent_conversation_id"
			UNION ALL
			SELECT p."id", p."parent_conversation_id" FROM "conversations" p JOIN "up" ON p."id" = "up"."parent_conversation_id"
		)
		SELECT o."id" FROM "up" JOIN "agent" a ON a."conversation_id" = "up"."id" JOIN "organization" o ON o."id" = a."organization_id" LIMIT 1
	), c."created_at"
	FROM "conversations" c
	WHERE c."id" IN (SELECT m."conversation_id" FROM "messages" m WHERE m."id" = ANY(p_ids))
		AND NOT EXISTS (SELECT 1 FROM "thread" t WHERE t."id" = c."id")
	ON CONFLICT ("id") DO NOTHING;

	INSERT INTO "message" ("id", "thread_id", "seq", "client_key", "role", "author_kind", "author_user_id", "author_agent_id", "author_automation_id", "author_model", "external_author", "via_client_id", "parts", "metadata", "revision", "turn_id", "awaits_turn_id", "taken_after_step", "created_at", "placed_at", "finished_at", "withdrawn_at")
	SELECT
		m."id",
		t."id",
		m."seq",
		m."client_id",
		m."role",
		m."sender",
		author."id",
		m."sender_agent_id",
		m."sender_automation_id",
		m."sender_model",
		CASE WHEN m."sender" <> 'member' AND m."sender_name" IS NOT NULL AND num_nonnulls(m."sender_agent_id", m."sender_automation_id") = 0 THEN jsonb_build_object('name', m."sender_name") END,
		m."via_client_id",
		CASE WHEN m."finished_at" IS NOT NULL THEN m."parts" END,
		CASE WHEN m."finished_at" IS NOT NULL THEN m."metadata" END,
		CASE WHEN m."finished_at" IS NOT NULL THEN m."revision" END,
		tu."id",
		m."awaits_turn_id",
		m."taken_after_step",
		m."created_at",
		m."placed_at",
		m."finished_at",
		m."withdrawn_at"
	FROM "messages" m
	JOIN "thread" t ON t."id" = m."conversation_id"
	LEFT JOIN "user" author ON author."id" = m."sender_user_id"
	LEFT JOIN "turns" tu ON tu."id" = m."turn_id"
	WHERE m."id" = ANY(p_ids)
	ON CONFLICT ("id") DO UPDATE SET
		"thread_id" = EXCLUDED."thread_id",
		"seq" = EXCLUDED."seq",
		"client_key" = EXCLUDED."client_key",
		"role" = EXCLUDED."role",
		"author_kind" = EXCLUDED."author_kind",
		"author_user_id" = EXCLUDED."author_user_id",
		"author_agent_id" = EXCLUDED."author_agent_id",
		"author_automation_id" = EXCLUDED."author_automation_id",
		"author_model" = EXCLUDED."author_model",
		"external_author" = EXCLUDED."external_author",
		"via_client_id" = EXCLUDED."via_client_id",
		"parts" = CASE WHEN "message"."parts" IS NOT DISTINCT FROM EXCLUDED."parts" THEN "message"."parts" ELSE EXCLUDED."parts" END,
		"metadata" = EXCLUDED."metadata",
		"revision" = EXCLUDED."revision",
		"turn_id" = EXCLUDED."turn_id",
		"awaits_turn_id" = EXCLUDED."awaits_turn_id",
		"taken_after_step" = EXCLUDED."taken_after_step",
		"created_at" = EXCLUDED."created_at",
		"placed_at" = EXCLUDED."placed_at",
		"finished_at" = EXCLUDED."finished_at",
		"withdrawn_at" = EXCLUDED."withdrawn_at";
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_from_inbox"(p_ids uuid[]) RETURNS void LANGUAGE plpgsql SET TimeZone = 'UTC' AS $mirror$
DECLARE
	v_roots uuid[];
BEGIN
	SELECT array_agg(DISTINCT root."id") INTO v_roots
	FROM "inbox_message" m
	JOIN "inbox_message" root ON root."agent_id" = m."agent_id" AND root."chat_id" = m."thread_root"
	WHERE m."id" = ANY(p_ids) AND NOT EXISTS (SELECT 1 FROM "message" x WHERE x."id" = root."id");

	IF v_roots IS NOT NULL THEN
		PERFORM 1 FROM "inbox_message" m WHERE m."id" = ANY(v_roots) ORDER BY m."id" FOR NO KEY UPDATE;
		PERFORM "message_from_inbox"(v_roots);
	END IF;

	INSERT INTO "thread" ("id", "kind", "agent_id", "organization_id", "created_at")
	SELECT a."id", 'manager_chat', a."id", o."id", a."created_at"
	FROM "agent" a
	JOIN "organization" o ON o."id" = a."organization_id"
	WHERE a."id" IN (SELECT m."agent_id" FROM "inbox_message" m WHERE m."id" = ANY(p_ids) AND m."thread_root" IS NULL)
		AND NOT EXISTS (SELECT 1 FROM "thread" t WHERE t."id" = a."id")
	ON CONFLICT ("id") DO NOTHING;

	INSERT INTO "thread" ("id", "kind", "inbox_item_id", "organization_id", "created_at")
	SELECT i."id", 'inbox', i."id", o."id", i."posted_at"
	FROM "inbox_item" i
	JOIN "agent" a ON a."id" = i."agent_id"
	JOIN "organization" o ON o."id" = i."organization_id"
	WHERE i."id" IN (SELECT m."item_id" FROM "inbox_message" m WHERE m."id" = ANY(p_ids) AND m."chat_id" IS NULL)
		AND NOT EXISTS (SELECT 1 FROM "thread" t WHERE t."id" = i."id")
	ON CONFLICT ("id") DO NOTHING;

	INSERT INTO "thread" ("id", "kind", "agent_id", "parent_message_id", "organization_id", "thread_summary", "created_at")
	SELECT root."id", 'manager_chat', a."id", root."id", o."id", root."thread_summary", root."created_at"
	FROM "inbox_message" root
	JOIN "message" parent ON parent."id" = root."id"
	JOIN "agent" a ON a."id" = root."agent_id"
	JOIN "organization" o ON o."id" = a."organization_id"
	WHERE (root."agent_id", root."chat_id") IN (SELECT m."agent_id", m."thread_root" FROM "inbox_message" m WHERE m."id" = ANY(p_ids) AND m."thread_root" IS NOT NULL)
		AND NOT EXISTS (SELECT 1 FROM "thread" t WHERE t."id" = root."id")
	ON CONFLICT ("id") DO NOTHING;

	INSERT INTO "message" ("id", "thread_id", "seq", "client_key", "chat_id", "inbox_item_id", "role", "author_kind", "author_user_id", "author_agent_id", "external_author", "via_client_id", "addressee_user_id", "text", "item_text", "ask", "answers", "attachments", "edit_history", "intent", "suggestion", "broadcast", "growing", "turn_id", "line_id", "created_at", "edited_at")
	SELECT
		m."id",
		t."id",
		m."seq",
		m."client_key",
		m."chat_id",
		i."id",
		CASE m."author" WHEN 'member' THEN 'user' ELSE 'assistant' END,
		m."author",
		author."id",
		CASE WHEN m."author" = 'agent' THEN coalesce(m."agent_id", i."agent_id") END,
		m."slack_author",
		m."via_client_id",
		addressee."id",
		m."text",
		m."item_text",
		m."ask",
		m."answers",
		m."attachments",
		(SELECT jsonb_agg(jsonb_build_object('text', v."text", 'written_at', v."written_at", 'replaced_at', v."replaced_at") ORDER BY v."replaced_at", v."id") FROM "inbox_message_version" v WHERE v."message_id" = m."id"),
		m."intent",
		m."suggestion",
		m."broadcast",
		m."growing",
		tu."id",
		m."line_id",
		m."created_at",
		m."edited_at"
	FROM "inbox_message" m
	LEFT JOIN "inbox_message" root ON root."agent_id" = m."agent_id" AND root."chat_id" = m."thread_root"
	JOIN "thread" t ON t."id" = CASE WHEN m."chat_id" IS NULL THEN m."item_id" WHEN m."thread_root" IS NULL THEN m."agent_id" ELSE root."id" END
	LEFT JOIN "inbox_item" i ON i."id" = m."item_id"
	LEFT JOIN "user" author ON author."id" = m."user_id"
	LEFT JOIN "user" addressee ON addressee."id" = m."addressee_id"
	LEFT JOIN "turns" tu ON tu."id" = m."turn_id"
	WHERE m."id" = ANY(p_ids)
	ON CONFLICT ("id") DO UPDATE SET
		"thread_id" = EXCLUDED."thread_id",
		"seq" = EXCLUDED."seq",
		"client_key" = EXCLUDED."client_key",
		"chat_id" = EXCLUDED."chat_id",
		"inbox_item_id" = EXCLUDED."inbox_item_id",
		"role" = EXCLUDED."role",
		"author_kind" = EXCLUDED."author_kind",
		"author_user_id" = EXCLUDED."author_user_id",
		"author_agent_id" = EXCLUDED."author_agent_id",
		"external_author" = EXCLUDED."external_author",
		"via_client_id" = EXCLUDED."via_client_id",
		"addressee_user_id" = EXCLUDED."addressee_user_id",
		"text" = EXCLUDED."text",
		"item_text" = EXCLUDED."item_text",
		"ask" = EXCLUDED."ask",
		"answers" = EXCLUDED."answers",
		"attachments" = EXCLUDED."attachments",
		"edit_history" = EXCLUDED."edit_history",
		"intent" = EXCLUDED."intent",
		"suggestion" = EXCLUDED."suggestion",
		"broadcast" = EXCLUDED."broadcast",
		"growing" = EXCLUDED."growing",
		"turn_id" = EXCLUDED."turn_id",
		"line_id" = EXCLUDED."line_id",
		"created_at" = EXCLUDED."created_at",
		"edited_at" = EXCLUDED."edited_at";

	UPDATE "thread" t SET "thread_summary" = root."thread_summary"
	FROM "inbox_message" root
	WHERE root."id" = ANY(p_ids) AND t."parent_message_id" = root."id"
		AND t."thread_summary" IS DISTINCT FROM root."thread_summary";
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "thread_from_description_comment"(p_ids uuid[]) RETURNS void LANGUAGE plpgsql SET TimeZone = 'UTC' AS $mirror$
BEGIN
	INSERT INTO "thread" ("id", "kind", "organization_id", "task_id", "attachment_id", "page_id", "page_version", "page_element", "scope", "quote", "anchor_from", "anchor_to", "section", "media_id", "media_region", "media_timestamp_ms", "status", "revision", "created_at", "updated_at")
	SELECT d."id", 'description_comment', o."id", ta."id", at."id", d."page_id", d."page_version", d."page_element", d."scope", d."quote", d."anchor_from", d."anchor_to", d."section", d."media_id", d."media_region", d."media_timestamp_ms", d."status", d."revision", d."created_at", d."updated_at"
	FROM "description_comment_thread" d
	JOIN "organization" o ON o."id" = d."workspace_id"
	LEFT JOIN "task" ta ON ta."id" = d."task_id"
	LEFT JOIN "attachment" at ON at."id" = d."attachment_id"
	WHERE d."id" = ANY(p_ids) AND num_nonnulls(ta."id", at."id", d."page_id") > 0
	ON CONFLICT ("id") DO UPDATE SET
		"organization_id" = EXCLUDED."organization_id",
		"task_id" = EXCLUDED."task_id",
		"attachment_id" = EXCLUDED."attachment_id",
		"page_id" = EXCLUDED."page_id",
		"page_version" = EXCLUDED."page_version",
		"page_element" = EXCLUDED."page_element",
		"scope" = EXCLUDED."scope",
		"quote" = EXCLUDED."quote",
		"anchor_from" = EXCLUDED."anchor_from",
		"anchor_to" = EXCLUDED."anchor_to",
		"section" = EXCLUDED."section",
		"media_id" = EXCLUDED."media_id",
		"media_region" = EXCLUDED."media_region",
		"media_timestamp_ms" = EXCLUDED."media_timestamp_ms",
		"status" = EXCLUDED."status",
		"revision" = EXCLUDED."revision",
		"created_at" = EXCLUDED."created_at",
		"updated_at" = EXCLUDED."updated_at";
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_from_description_comment"(p_ids uuid[]) RETURNS void LANGUAGE plpgsql SET TimeZone = 'UTC' AS $mirror$
DECLARE
	v_threads uuid[];
BEGIN
	SELECT array_agg(DISTINCT c."thread_id") INTO v_threads
	FROM "description_comment" c
	WHERE c."id" = ANY(p_ids) AND NOT EXISTS (SELECT 1 FROM "thread" t WHERE t."id" = c."thread_id");

	IF v_threads IS NOT NULL THEN
		PERFORM 1 FROM "description_comment_thread" d WHERE d."id" = ANY(v_threads) ORDER BY d."id" FOR NO KEY UPDATE;
		PERFORM "thread_from_description_comment"(v_threads);
	END IF;

	INSERT INTO "message" ("id", "thread_id", "seq", "client_key", "role", "entry_kind", "author_kind", "author_user_id", "author_agent_id", "asked_actor", "asked_agent_id", "text", "edit_history", "created_at", "edited_at")
	SELECT
		c."id",
		t."id",
		c."seq",
		c."client_key",
		CASE c."actor" WHEN 'member' THEN 'user' ELSE 'assistant' END,
		c."kind",
		c."actor",
		author."id",
		c."agent_id",
		c."asked_actor",
		asked."id",
		c."words",
		(SELECT jsonb_agg(jsonb_build_object('text', v."words", 'written_at', v."written_at", 'replaced_at', v."replaced_at") ORDER BY v."replaced_at", v."id") FROM "description_comment_version" v WHERE v."comment_id" = c."id"),
		c."created_at",
		c."edited_at"
	FROM "description_comment" c
	JOIN "thread" t ON t."id" = c."thread_id"
	LEFT JOIN "user" author ON author."id" = c."user_id"
	LEFT JOIN "agent" asked ON asked."id" = c."asked_agent_id"
	WHERE c."id" = ANY(p_ids)
	ON CONFLICT ("id") DO UPDATE SET
		"thread_id" = EXCLUDED."thread_id",
		"seq" = EXCLUDED."seq",
		"client_key" = EXCLUDED."client_key",
		"role" = EXCLUDED."role",
		"entry_kind" = EXCLUDED."entry_kind",
		"author_kind" = EXCLUDED."author_kind",
		"author_user_id" = EXCLUDED."author_user_id",
		"author_agent_id" = EXCLUDED."author_agent_id",
		"asked_actor" = EXCLUDED."asked_actor",
		"asked_agent_id" = EXCLUDED."asked_agent_id",
		"text" = EXCLUDED."text",
		"edit_history" = EXCLUDED."edit_history",
		"created_at" = EXCLUDED."created_at",
		"edited_at" = EXCLUDED."edited_at";
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_transcript"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD."id" <> NEW."id") THEN
		DELETE FROM "message" WHERE "id" = OLD."id";
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "message_from_transcript"(ARRAY[NEW."id"]);
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_inbox"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD."id" <> NEW."id") THEN
		DELETE FROM "message" WHERE "id" = OLD."id";
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "message_from_inbox"(ARRAY[NEW."id"]);
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_description_comment_thread"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD."id" <> NEW."id") THEN
		DELETE FROM "thread" WHERE "id" = OLD."id";
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "thread_from_description_comment"(ARRAY[NEW."id"]);
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_description_comment"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD."id" <> NEW."id") THEN
		DELETE FROM "message" WHERE "id" = OLD."id";
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "message_from_description_comment"(ARRAY[NEW."id"]);
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_inbox_version"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	PERFORM "message_from_inbox"(ARRAY[CASE WHEN TG_OP = 'DELETE' THEN OLD."message_id" ELSE NEW."message_id" END]);
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_description_comment_version"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	PERFORM "message_from_description_comment"(ARRAY[CASE WHEN TG_OP = 'DELETE' THEN OLD."comment_id" ELSE NEW."comment_id" END]);
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "messages" FOR EACH ROW EXECUTE FUNCTION "message_mirror_transcript"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_update" AFTER UPDATE ON "messages" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."conversation_id" IS DISTINCT FROM NEW."conversation_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."client_id" IS DISTINCT FROM NEW."client_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."turn_id" IS DISTINCT FROM NEW."turn_id" OR OLD."awaits_turn_id" IS DISTINCT FROM NEW."awaits_turn_id" OR OLD."taken_after_step" IS DISTINCT FROM NEW."taken_after_step" OR OLD."finished_at" IS DISTINCT FROM NEW."finished_at" OR OLD."withdrawn_at" IS DISTINCT FROM NEW."withdrawn_at" OR OLD."placed_at" IS DISTINCT FROM NEW."placed_at" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."sender" IS DISTINCT FROM NEW."sender" OR OLD."sender_user_id" IS DISTINCT FROM NEW."sender_user_id" OR OLD."sender_name" IS DISTINCT FROM NEW."sender_name" OR OLD."sender_model" IS DISTINCT FROM NEW."sender_model" OR OLD."sender_agent_id" IS DISTINCT FROM NEW."sender_agent_id" OR OLD."sender_automation_id" IS DISTINCT FROM NEW."sender_automation_id" OR OLD."via_client_id" IS DISTINCT FROM NEW."via_client_id" OR (NEW."finished_at" IS NOT NULL AND (OLD."revision" IS DISTINCT FROM NEW."revision" OR OLD."metadata" IS DISTINCT FROM NEW."metadata" OR OLD."parts" IS DISTINCT FROM NEW."parts"))) EXECUTE FUNCTION "message_mirror_transcript"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "inbox_message" FOR EACH ROW EXECUTE FUNCTION "message_mirror_inbox"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_update" AFTER UPDATE ON "inbox_message" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "message_mirror_inbox"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "description_comment_thread" FOR EACH ROW EXECUTE FUNCTION "message_mirror_description_comment_thread"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_update" AFTER UPDATE ON "description_comment_thread" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "message_mirror_description_comment_thread"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "description_comment" FOR EACH ROW EXECUTE FUNCTION "message_mirror_description_comment"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_update" AFTER UPDATE ON "description_comment" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "message_mirror_description_comment"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "inbox_message_version" FOR EACH ROW EXECUTE FUNCTION "message_mirror_inbox_version"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_update" AFTER UPDATE ON "inbox_message_version" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "message_mirror_inbox_version"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_write" AFTER INSERT OR DELETE ON "description_comment_version" FOR EACH ROW EXECUTE FUNCTION "message_mirror_description_comment_version"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_update" AFTER UPDATE ON "description_comment_version" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "message_mirror_description_comment_version"();
