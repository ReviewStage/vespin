-- "account_allowed_command" is declared no longer: its rows move into "user"."preferences" under "allowedCommands", and
-- this release reads and writes them only there. The release before it still reads and writes the table while this one
-- migrates, so the next release's migration drops it (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "user", "account_allowed_command" IN ACCESS EXCLUSIVE MODE;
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
-- Until the table goes, this trigger carries each of that release's writes over, so a command a member removes stays
-- removed. Both releases may add one prefix under two ids, so a removal matches either. An edit of a command the new release already
-- removed carries nothing.
CREATE OR REPLACE FUNCTION "account_allowed_command_carried"() RETURNS trigger LANGUAGE plpgsql AS $account_allowed_command_carried$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		UPDATE "user" SET "preferences" = "preferences" || jsonb_build_object('allowedCommands', (
			SELECT coalesce(jsonb_agg("kept"."command" ORDER BY "kept"."place"), '[]')
			FROM jsonb_array_elements("preferences" -> 'allowedCommands') WITH ORDINALITY AS "kept"("command", "place")
			WHERE "kept"."command" ->> 'id' <> OLD."id"::text AND "kept"."command" -> 'prefix' <> to_jsonb(OLD."prefix")
		))
		WHERE "id" = OLD."user_id" AND EXISTS (
			SELECT FROM jsonb_array_elements("preferences" -> 'allowedCommands') AS "kept"("command")
			WHERE "kept"."command" ->> 'id' = OLD."id"::text OR "kept"."command" -> 'prefix' = to_jsonb(OLD."prefix")
		);
		IF TG_OP = 'DELETE' OR NOT FOUND THEN
			RETURN NULL;
		END IF;
	END IF;
	UPDATE "user" SET "preferences" = "preferences" || jsonb_build_object(
		'allowedCommands',
		coalesce("preferences" -> 'allowedCommands', '[]') || jsonb_build_array(jsonb_build_object(
			'id', NEW."id",
			'prefix', NEW."prefix",
			'agentId', NEW."agent_id",
			'createdAt', to_char(NEW."created_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
		))
	)
	WHERE "id" = NEW."user_id" AND NOT EXISTS (
		SELECT FROM jsonb_array_elements("preferences" -> 'allowedCommands') AS "kept"("command")
		WHERE "kept"."command" -> 'prefix' = to_jsonb(NEW."prefix")
	);
	RETURN NULL;
END
$account_allowed_command_carried$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "account_allowed_command_carried" AFTER INSERT OR UPDATE OF "prefix" OR DELETE
ON "account_allowed_command" FOR EACH ROW EXECUTE FUNCTION "account_allowed_command_carried"();
--> statement-breakpoint
-- The copy below touches many accounts, and a row in "sync_log" and a notification for each would flood every reader, so
-- the capture of "user" is off while it runs. The lock keeps every other write out until this commits.
DROP TRIGGER IF EXISTS "app_sync_update" ON "user";
--> statement-breakpoint
-- An account that already holds "allowedCommands" is skipped, so a second run brings back no removed command.
UPDATE "user" SET "preferences" = "user"."preferences" || jsonb_build_object('allowedCommands', "held"."commands")
FROM (
	SELECT "user_id", jsonb_agg(jsonb_build_object(
		'id', "id",
		'prefix', "prefix",
		'agentId', "agent_id",
		'createdAt', to_char("created_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	) ORDER BY "created_at", "id") AS "commands"
	FROM "account_allowed_command"
	GROUP BY "user_id"
) AS "held"
WHERE "user"."id" = "held"."user_id" AND "user"."preferences" -> 'allowedCommands' IS NULL;
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "user" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" OR OLD."preferences" IS DISTINCT FROM NEW."preferences") EXECUTE FUNCTION "app_sync_user"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
