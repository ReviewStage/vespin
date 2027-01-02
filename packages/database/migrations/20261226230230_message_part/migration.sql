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
			LOCK TABLE "messages" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "message_part" (
	"message_id" uuid,
	"place" integer,
	"part" jsonb NOT NULL,
	CONSTRAINT "message_part_pkey" PRIMARY KEY("message_id","place")
);
--> statement-breakpoint
ALTER TABLE "message_part" ADD CONSTRAINT "message_part_message_id_messages_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE FUNCTION "message_part_mirror"() RETURNS trigger LANGUAGE plpgsql AS $message_part_mirror$
BEGIN
	IF TG_OP = 'INSERT' OR NOT EXISTS (SELECT 1 FROM "message_part" WHERE "message_id" = NEW."id") THEN
		INSERT INTO "message_part" ("message_id", "place", "part")
		SELECT NEW."id", held."place" - 1, held."part"
		FROM jsonb_array_elements(NEW."parts") WITH ORDINALITY AS held("part", "place");
		RETURN NULL;
	END IF;

	INSERT INTO "message_part" ("message_id", "place", "part")
	SELECT NEW."id", held."place" - 1, held."part"
	FROM jsonb_array_elements(NEW."parts") WITH ORDINALITY AS held("part", "place")
	LEFT JOIN jsonb_array_elements(OLD."parts") WITH ORDINALITY AS was("part", "place") USING ("place")
	WHERE was."part" IS DISTINCT FROM held."part"
	ON CONFLICT ("message_id", "place") DO UPDATE SET "part" = EXCLUDED."part";

	IF jsonb_array_length(NEW."parts") < jsonb_array_length(OLD."parts") THEN
		DELETE FROM "message_part" WHERE "message_id" = NEW."id" AND "place" >= jsonb_array_length(NEW."parts");
	END IF;
	RETURN NULL;
END
$message_part_mirror$;
--> statement-breakpoint
CREATE TRIGGER "message_part_mirror" AFTER INSERT OR UPDATE OF "parts" ON "messages" FOR EACH ROW EXECUTE FUNCTION "message_part_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
