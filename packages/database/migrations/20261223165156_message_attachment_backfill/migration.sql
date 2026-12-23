-- Copies every message's attachments written before "message_attachment_insert" stood. FOR SHARE holds an edit of one of these messages until the copy commits, so the trigger then replaces what was copied; a message the trigger already wrote is left as it is.
WITH "held" AS MATERIALIZED (
	SELECT "id", "attachments" FROM "inbox_message" WHERE "attachments" <> '[]'::jsonb FOR SHARE
)
INSERT INTO "message_attachment" ("inbox_message_id", "position", "attachment_id", "url", "media_type", "name", "caption", "text_offset", "marks", "comparison")
	SELECT "m"."id", "e"."place" - 1, "a"."id", "e"."file" ->> 'url', CASE WHEN "a"."id" IS NULL THEN "e"."file" ->> 'mediaType' END,
		"e"."file" ->> 'name', "e"."file" ->> 'caption', ("e"."file" ->> 'at')::integer, "e"."file" -> 'marks', "e"."file" -> 'comparison'
	FROM "held" AS "m"
	CROSS JOIN LATERAL jsonb_array_elements("m"."attachments") WITH ORDINALITY AS "e"("file", "place")
	LEFT JOIN "attachment" AS "a" ON "a"."id" = ("e"."file" ->> 'id')::uuid
	WHERE "a"."id" IS NOT NULL OR "e"."file" ? 'url'
	ON CONFLICT ("inbox_message_id", "position") DO NOTHING;--> statement-breakpoint
-- The ids whose "attachment" row is already gone, with no words of the message, so a later look can tell what was left out; the migration that drops "inbox_message"."attachments" drops this table too.
CREATE TABLE "_cleanup_inbox_message_attachment_dangling" ("message_id" uuid NOT NULL, "position" smallint NOT NULL, "attachment_id" uuid NOT NULL, PRIMARY KEY ("message_id", "position"));--> statement-breakpoint
INSERT INTO "_cleanup_inbox_message_attachment_dangling" ("message_id", "position", "attachment_id")
	SELECT "m"."id", "e"."place" - 1, ("e"."file" ->> 'id')::uuid
	FROM "inbox_message" AS "m"
	CROSS JOIN LATERAL jsonb_array_elements("m"."attachments") WITH ORDINALITY AS "e"("file", "place")
	WHERE "m"."attachments" <> '[]'::jsonb AND "e"."file" ? 'id'
		AND NOT EXISTS (SELECT 1 FROM "attachment" AS "a" WHERE "a"."id" = ("e"."file" ->> 'id')::uuid);
