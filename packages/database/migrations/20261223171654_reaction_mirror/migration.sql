CREATE FUNCTION "message_id_of_agent_line"(p_reactor uuid, p_line text) RETURNS uuid LANGUAGE sql STABLE AS $mirror$
	SELECT m."id" FROM "agent" a JOIN "messages" m ON m."conversation_id" = a."conversation_id" AND m."client_id" = p_line WHERE a."id" = p_reactor
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_id_of_chat_mark"(p_agent uuid, p_chat text, p_inbox uuid) RETURNS uuid LANGUAGE sql STABLE AS $mirror$
	SELECT coalesce(p_inbox, (SELECT m."id" FROM "inbox_message" m WHERE m."agent_id" = p_agent AND m."chat_id" = p_chat))
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "reaction_mirror_agent_message"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "reaction" WHERE "message_id" = "message_id_of_agent_line"(OLD."reactor_agent_id", OLD."line_id") AND "kind" = OLD."kind" AND "actor_agent_id" = OLD."reactor_agent_id";
	ELSE
		INSERT INTO "reaction" ("message_id", "actor_kind", "actor_agent_id", "kind", "emoji", "created_at")
		SELECT m."id", 'agent', NEW."reactor_agent_id", NEW."kind", NEW."emoji", NEW."created_at"
		FROM "message" m WHERE m."id" = "message_id_of_agent_line"(NEW."reactor_agent_id", NEW."line_id")
		ON CONFLICT DO NOTHING;
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "reaction_mirror_manager_chat"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "reaction"
		WHERE "message_id" = "message_id_of_chat_mark"(OLD."agent_id", OLD."message_id", OLD."inbox_message_id") AND "kind" = OLD."kind"
			AND CASE WHEN OLD."reactor_user_id" IS NULL THEN "actor_agent_id" = OLD."agent_id" ELSE "actor_user_id" = OLD."reactor_user_id" END;
	ELSE
		INSERT INTO "reaction" ("message_id", "actor_kind", "actor_user_id", "actor_agent_id", "kind", "emoji", "created_at")
		SELECT m."id", CASE WHEN NEW."reactor_user_id" IS NULL THEN 'agent' ELSE 'member' END, NEW."reactor_user_id", CASE WHEN NEW."reactor_user_id" IS NULL THEN NEW."agent_id" END, NEW."kind", NEW."emoji", NEW."created_at"
		FROM "message" m WHERE m."id" = "message_id_of_chat_mark"(NEW."agent_id", NEW."message_id", NEW."inbox_message_id")
		ON CONFLICT DO NOTHING;
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "message_mirror_pin"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		UPDATE "message" SET "pinned_at" = NULL, "pinned_by_user_id" = NULL, "pinned_by_agent_id" = NULL
		WHERE "id" = "message_id_of_chat_mark"(OLD."agent_id", OLD."message_id", OLD."inbox_message_id");
	ELSE
		UPDATE "message" SET "pinned_at" = NEW."pinned_at", "pinned_by_user_id" = NEW."pinned_by_user_id", "pinned_by_agent_id" = CASE WHEN NEW."pinned_by_kind" = 'agent' THEN NEW."agent_id" END
		WHERE "id" = "message_id_of_chat_mark"(NEW."agent_id", NEW."message_id", NEW."inbox_message_id");
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_write" AFTER INSERT OR DELETE ON "agent_message_reaction" FOR EACH ROW EXECUTE FUNCTION "reaction_mirror_agent_message"();
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_write" AFTER INSERT OR DELETE ON "manager_chat_reaction" FOR EACH ROW EXECUTE FUNCTION "reaction_mirror_manager_chat"();
--> statement-breakpoint
CREATE TRIGGER "message_mirror_pin" AFTER INSERT OR DELETE OR UPDATE OF "pinned_by_user_id" ON "manager_chat_pin" FOR EACH ROW EXECUTE FUNCTION "message_mirror_pin"();
