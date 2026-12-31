-- One "reaction" table on "message"("id"), and triggers that copy each write of the three older reaction tables into it
-- in the writer's transaction, so the release still serving is covered too. A foreign key or a trigger locks the
-- table it is on against writes, so all of them are locked first, under a short lock_timeout, letting go and backing
-- off between attempts. The triggers and functions go with the older tables.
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
			LOCK TABLE "user", "agent", "message", "agent_message_reaction", "manager_chat_reaction", "description_comment_reaction" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "reaction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"message_id" uuid NOT NULL,
	"reactor_user_id" text,
	"reactor_agent_id" uuid,
	"kind" text NOT NULL,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "reaction_message_kind_reactor" UNIQUE NULLS NOT DISTINCT("message_id","kind","reactor_user_id","reactor_agent_id"),
	CONSTRAINT "reaction_reactor" CHECK (num_nonnulls("reactor_user_id", "reactor_agent_id") = 1),
	CONSTRAINT "reaction_kind" CHECK ("kind" <> '' and "emoji" <> '')
);
--> statement-breakpoint
CREATE INDEX "reaction_reactor_user" ON "reaction" ("reactor_user_id") WHERE "reactor_user_id" is not null;--> statement-breakpoint
CREATE INDEX "reaction_reactor_agent" ON "reaction" ("reactor_agent_id") WHERE "reactor_agent_id" is not null;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_message_id_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_reactor_user_id_user_id_fkey" FOREIGN KEY ("reactor_user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_reactor_agent_id_agent_id_fkey" FOREIGN KEY ("reactor_agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE FUNCTION "reaction_message_of_line"(p_reactor uuid, p_line text) RETURNS uuid LANGUAGE sql STABLE AS $mirror$
	SELECT m."id" FROM "messages" m JOIN "agent" a ON a."conversation_id" = m."conversation_id" WHERE a."id" = p_reactor AND m."client_id" = p_line
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "reaction_message_of_chat"(p_inbox_message uuid, p_agent uuid, p_chat text) RETURNS uuid LANGUAGE sql STABLE AS $mirror$
	SELECT coalesce(p_inbox_message, (SELECT m."id" FROM "inbox_message" m WHERE m."agent_id" = p_agent AND m."chat_id" = p_chat))
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "reaction_give"(p_message uuid, p_user text, p_agent uuid, p_kind text, p_emoji text, p_at timestamptz) RETURNS void LANGUAGE sql AS $mirror$
	INSERT INTO "reaction" ("message_id", "reactor_user_id", "reactor_agent_id", "kind", "emoji", "created_at")
	SELECT p_message, p_user, p_agent, p_kind, p_emoji, p_at WHERE p_message IS NOT NULL
	ON CONFLICT DO NOTHING
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "reaction_take"(p_message uuid, p_user text, p_agent uuid, p_kind text) RETURNS void LANGUAGE sql AS $mirror$
	DELETE FROM "reaction" WHERE "message_id" = p_message AND "kind" = p_kind AND "reactor_user_id" IS NOT DISTINCT FROM p_user AND "reactor_agent_id" IS NOT DISTINCT FROM p_agent
$mirror$;
--> statement-breakpoint
CREATE FUNCTION "reaction_mirror_agent_message"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		PERFORM "reaction_take"("reaction_message_of_line"(OLD."reactor_agent_id", OLD."line_id"), NULL, OLD."reactor_agent_id", OLD."kind");
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "reaction_give"("reaction_message_of_line"(NEW."reactor_agent_id", NEW."line_id"), NULL, NEW."reactor_agent_id", NEW."kind", NEW."emoji", NEW."created_at");
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_write" AFTER INSERT OR DELETE ON "agent_message_reaction" FOR EACH ROW EXECUTE FUNCTION "reaction_mirror_agent_message"();
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_update" AFTER UPDATE ON "agent_message_reaction" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "reaction_mirror_agent_message"();
--> statement-breakpoint
CREATE FUNCTION "reaction_mirror_manager_chat"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		PERFORM "reaction_take"("reaction_message_of_chat"(OLD."inbox_message_id", OLD."agent_id", OLD."message_id"), OLD."reactor_user_id", CASE WHEN OLD."reactor_user_id" IS NULL THEN OLD."agent_id" END, OLD."kind");
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "reaction_give"("reaction_message_of_chat"(NEW."inbox_message_id", NEW."agent_id", NEW."message_id"), NEW."reactor_user_id", CASE WHEN NEW."reactor_user_id" IS NULL THEN NEW."agent_id" END, NEW."kind", NEW."emoji", NEW."created_at");
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_write" AFTER INSERT OR DELETE ON "manager_chat_reaction" FOR EACH ROW EXECUTE FUNCTION "reaction_mirror_manager_chat"();
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_update" AFTER UPDATE ON "manager_chat_reaction" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "reaction_mirror_manager_chat"();
--> statement-breakpoint
CREATE FUNCTION "reaction_mirror_description_comment"() RETURNS trigger LANGUAGE plpgsql AS $mirror$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		PERFORM "reaction_take"(OLD."comment_id", OLD."user_id", NULL, OLD."kind");
	END IF;
	IF TG_OP <> 'DELETE' THEN
		PERFORM "reaction_give"(NEW."comment_id", NEW."user_id", NULL, NEW."kind", NEW."emoji", NEW."created_at");
	END IF;
	RETURN NULL;
END
$mirror$;
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_write" AFTER INSERT OR DELETE ON "description_comment_reaction" FOR EACH ROW EXECUTE FUNCTION "reaction_mirror_description_comment"();
--> statement-breakpoint
CREATE TRIGGER "reaction_mirror_update" AFTER UPDATE ON "description_comment_reaction" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION "reaction_mirror_description_comment"();
