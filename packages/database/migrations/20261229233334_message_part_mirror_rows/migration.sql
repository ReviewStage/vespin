CREATE OR REPLACE FUNCTION "message_part_mirror"() RETURNS trigger LANGUAGE plpgsql AS $message_part_mirror$
BEGIN
	INSERT INTO "message_part" ("message_id", "place", "part")
	SELECT NEW."id", held."place" - 1, held."part"
	FROM jsonb_array_elements(NEW."parts") WITH ORDINALITY AS held("part", "place")
	LEFT JOIN "message_part" AS was ON was."message_id" = NEW."id" AND was."place" = held."place" - 1
	WHERE was."part" IS DISTINCT FROM held."part"
	ON CONFLICT ("message_id", "place") DO UPDATE SET "part" = EXCLUDED."part";

	DELETE FROM "message_part" WHERE "message_id" = NEW."id" AND "place" >= jsonb_array_length(NEW."parts");
	RETURN NULL;
END
$message_part_mirror$;
