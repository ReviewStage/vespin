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
			LOCK TABLE "public"."account_sound", "public"."attachment", "public"."attachment_blob_tombstone", "public"."claude_session_blob" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."account_sound" SET SCHEMA "media";
--> statement-breakpoint
ALTER TABLE "media"."account_sound" RENAME TO "sound";
--> statement-breakpoint
ALTER TABLE "media"."sound" RENAME CONSTRAINT "account_sound_user_id_user_id_fkey" TO "sound_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "media"."sound" RENAME CONSTRAINT "account_sound_pkey" TO "sound_pkey";
--> statement-breakpoint
CREATE VIEW "public"."account_sound" AS SELECT * FROM "media"."sound";
--> statement-breakpoint
ALTER TABLE "public"."attachment" SET SCHEMA "media";
--> statement-breakpoint
ALTER TABLE "media"."attachment" RENAME CONSTRAINT "attachment_conversation_id_conversations_id_fkey" TO "attachment_conversation_id_conversation_id_fkey";
--> statement-breakpoint
ALTER TABLE "media"."attachment" RENAME CONSTRAINT "attachment_plan_comment_id_plan_comment_id_fkey" TO "attachment_description_comment_id_description_comment_id_fkey";
--> statement-breakpoint
ALTER TABLE "media"."attachment" RENAME CONSTRAINT "attachment_composer_draft_id_composer_draft_id_fkey" TO "attachment_composer_draft_id_draft_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."attachment" AS SELECT * FROM "media"."attachment";
--> statement-breakpoint
ALTER TABLE "public"."attachment_blob_tombstone" SET SCHEMA "media";
--> statement-breakpoint
ALTER TABLE "media"."attachment_blob_tombstone" RENAME TO "blob_tombstone";
--> statement-breakpoint
ALTER TABLE "media"."blob_tombstone" RENAME CONSTRAINT "attachment_blob_tombstone_pkey" TO "blob_tombstone_pkey";
--> statement-breakpoint
CREATE VIEW "public"."attachment_blob_tombstone" AS SELECT * FROM "media"."blob_tombstone";
--> statement-breakpoint
ALTER TABLE "public"."claude_session_blob" SET SCHEMA "media";
--> statement-breakpoint
CREATE VIEW "public"."claude_session_blob" AS SELECT * FROM "media"."claude_session_blob";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."attachment_blob_tombstone"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	INSERT INTO "media"."blob_tombstone" ("key")
	SELECT "stored"."key" FROM (VALUES (OLD."blob_key"), (OLD."phone_blob_key")) AS "stored"("key")
	WHERE "stored"."key" IS NOT NULL
	ON CONFLICT ("key") DO NOTHING;
	RETURN OLD;
END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."claude_session_blob_refs"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	IF TG_OP <> 'INSERT' AND OLD."blob_keys" IS NOT NULL THEN
		UPDATE "media"."claude_session_blob" SET "refs" = "refs" - 1
		WHERE "key" = ANY (OLD."blob_keys") AND "refs" > 0;
		WITH "released" AS (
			DELETE FROM "media"."claude_session_blob"
			WHERE "key" = ANY (OLD."blob_keys") AND "refs" = 0
			RETURNING "key"
		)
		INSERT INTO "media"."blob_tombstone" ("key")
		SELECT "key" FROM "released"
		ON CONFLICT ("key") DO NOTHING;
	END IF;
	IF TG_OP <> 'DELETE' AND NEW."blob_keys" IS NOT NULL THEN
		INSERT INTO "media"."claude_session_blob" ("key", "refs")
		SELECT DISTINCT "named"."key", 1 FROM unnest(NEW."blob_keys") AS "named"("key")
		ON CONFLICT ("key") DO UPDATE SET "refs" = "claude_session_blob"."refs" + 1;
		DELETE FROM "media"."blob_tombstone" WHERE "key" = ANY (NEW."blob_keys");
	END IF;
	RETURN NULL;
END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."runner_line_blob_tombstone"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	INSERT INTO "media"."blob_tombstone" ("key")
	SELECT "file" ->> 'blobKey' FROM jsonb_array_elements(OLD."files") AS "file"
	WHERE "file" ->> 'blobKey' IS NOT NULL
	ON CONFLICT ("key") DO NOTHING;
	RETURN OLD;
END
$function$;
