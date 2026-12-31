-- The new foreign keys and triggers take SHARE ROW EXCLUSIVE on "inbox_message" and "attachment", so both are taken
-- first, as 20261216022226_comment_threads_on_attachment takes its locks: under a short lock_timeout of their own,
-- letting them go and backing off holding none between attempts.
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
			LOCK TABLE "inbox_message", "attachment" IN SHARE ROW EXCLUSIVE MODE;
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
-- With the locks held, no statement below waits on another; one that does gives up rather than
-- queueing live traffic behind it.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
CREATE TABLE "message_attachment" (
	"inbox_message_id" uuid,
	"position" smallint,
	"attachment_id" uuid,
	"url" text,
	"media_type" text,
	"name" text,
	"caption" text,
	"text_offset" integer,
	"marks" jsonb,
	"comparison" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_attachment_pkey" PRIMARY KEY("inbox_message_id","position"),
	CONSTRAINT "message_attachment_position" CHECK ("position" >= 0),
	CONSTRAINT "message_attachment_one_source" CHECK (num_nonnulls("attachment_id", "url") = 1),
	CONSTRAINT "message_attachment_url_fields" CHECK ("url" is null or ("name" is not null and "media_type" is not null)),
	CONSTRAINT "message_attachment_kept_fields" CHECK ("attachment_id" is null or "media_type" is null)
);
--> statement-breakpoint
CREATE INDEX "message_attachment_attachment" ON "message_attachment" ("attachment_id") WHERE "attachment_id" is not null;--> statement-breakpoint
ALTER TABLE "message_attachment" ADD CONSTRAINT "message_attachment_inbox_message_id_inbox_message_id_fkey" FOREIGN KEY ("inbox_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE NOT VALID;--> statement-breakpoint
ALTER TABLE "message_attachment" ADD CONSTRAINT "message_attachment_attachment_id_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachment"("id") ON DELETE CASCADE NOT VALID;--> statement-breakpoint
-- The ids whose "attachment" row is already gone, with no words of the message, so a later look can tell what was left out; the migration that drops "inbox_message"."attachments" drops this table too.
CREATE TABLE "_cleanup_inbox_message_attachment_dangling" ("message_id" uuid NOT NULL, "position" smallint NOT NULL, "attachment_id" uuid NOT NULL, PRIMARY KEY ("message_id", "position"));--> statement-breakpoint
-- The deployment from before this one writes only "inbox_message"."attachments" until its last run drains, so each write of that column reaches "message_attachment" here, in the writer's own transaction; a later migration drops the column with this trigger.
CREATE OR REPLACE FUNCTION "message_attachment_from_json"() RETURNS trigger LANGUAGE plpgsql AS $from_json$
BEGIN
	IF TG_OP = 'UPDATE' THEN
		DELETE FROM "message_attachment" WHERE "inbox_message_id" = NEW."id";
	END IF;
	INSERT INTO "message_attachment" ("inbox_message_id", "position", "attachment_id", "url", "media_type", "name", "caption", "text_offset", "marks", "comparison")
		SELECT NEW."id", "e"."place" - 1, "a"."id", "e"."file" ->> 'url', CASE WHEN "a"."id" IS NULL THEN "e"."file" ->> 'mediaType' END,
			"e"."file" ->> 'name', "e"."file" ->> 'caption', ("e"."file" ->> 'at')::integer, "e"."file" -> 'marks', "e"."file" -> 'comparison'
		FROM jsonb_array_elements(NEW."attachments") WITH ORDINALITY AS "e"("file", "place")
		LEFT JOIN "attachment" AS "a" ON "a"."id" = ("e"."file" ->> 'id')::uuid
		WHERE "a"."id" IS NOT NULL OR "e"."file" ? 'url';
	RETURN NULL;
END $from_json$;--> statement-breakpoint
CREATE TRIGGER "message_attachment_insert" AFTER INSERT ON "inbox_message" FOR EACH ROW WHEN (NEW."attachments" <> '[]'::jsonb) EXECUTE FUNCTION "message_attachment_from_json"();--> statement-breakpoint
CREATE TRIGGER "message_attachment_update" AFTER UPDATE OF "attachments" ON "inbox_message" FOR EACH ROW WHEN (OLD."attachments" IS DISTINCT FROM NEW."attachments") EXECUTE FUNCTION "message_attachment_from_json"();
