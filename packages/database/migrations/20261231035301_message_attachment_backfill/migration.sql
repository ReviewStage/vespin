-- no-transaction
-- Copies the attachments written before "message_attachment_insert" stood, 500 messages a commit. FOR SHARE holds an edit of a batch's messages until it commits, so the trigger then replaces what was copied. A second run leaves every row already there.
DO $$
DECLARE
	batch uuid[];
	after uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "inbox_message"
			WHERE "id" > after AND "attachments" <> '[]'::jsonb
			ORDER BY "id" LIMIT 500
		) AS "next";
		EXIT WHEN batch IS NULL;

		WITH "held" AS MATERIALIZED (
			SELECT "id", "attachments" FROM "inbox_message" WHERE "id" = ANY (batch) FOR SHARE
		), "entry" AS MATERIALIZED (
			SELECT "m"."id" AS "message_id", "e"."place" - 1 AS "position", "e"."file", "a"."id" AS "attachment_id"
			FROM "held" AS "m"
			CROSS JOIN LATERAL jsonb_array_elements("m"."attachments") WITH ORDINALITY AS "e"("file", "place")
			LEFT JOIN "attachment" AS "a" ON "a"."id" = ("e"."file" ->> 'id')::uuid
		), "dangling" AS (
			INSERT INTO "_cleanup_inbox_message_attachment_dangling" ("message_id", "position", "attachment_id")
				SELECT "message_id", "position", ("file" ->> 'id')::uuid FROM "entry"
				WHERE "attachment_id" IS NULL AND "file" ? 'id'
				ON CONFLICT DO NOTHING
		)
		INSERT INTO "message_attachment" ("inbox_message_id", "position", "attachment_id", "url", "media_type", "name", "caption", "text_offset", "marks", "comparison")
			SELECT "message_id", "position", "attachment_id", "file" ->> 'url', CASE WHEN "attachment_id" IS NULL THEN "file" ->> 'mediaType' END,
				"file" ->> 'name', "file" ->> 'caption', ("file" ->> 'at')::integer, "file" -> 'marks', "file" -> 'comparison'
			FROM "entry" WHERE "attachment_id" IS NOT NULL OR "file" ? 'url'
			ON CONFLICT ("inbox_message_id", "position") DO NOTHING;
		COMMIT;
		after := batch[cardinality(batch)];
	END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE "message_attachment" VALIDATE CONSTRAINT "message_attachment_inbox_message_id_inbox_message_id_fkey";
--> statement-breakpoint
ALTER TABLE "message_attachment" VALIDATE CONSTRAINT "message_attachment_attachment_id_attachment_id_fkey";
