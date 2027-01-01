-- "account_view_choice" is declared no longer: its rows move into "user"."preferences" under "viewChoices", and this
-- release reads and writes them only there. The release before it still reads and writes the table while this one
-- migrates and rolls out, so a trigger carries its writes over, and the next release's migration drops both
-- (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "user", "account_view_choice" IN ACCESS EXCLUSIVE MODE;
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
-- The table is no longer synced, so its capture goes now.
DROP TRIGGER IF EXISTS "app_sync_update" ON "account_view_choice";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "account_view_choice";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_account_view_choice"();
--> statement-breakpoint
-- The copy below touches many accounts, and a row in "sync_log" and a notification for each would flood every reader, so
-- the capture of "user" is off while it runs. The lock keeps every other write out until this commits.
DROP TRIGGER IF EXISTS "app_sync_update" ON "user";
--> statement-breakpoint
-- An account that already holds "viewChoices" is skipped, so a second run neither undoes a later choice nor brings
-- back a deleted one.
UPDATE "user" SET "preferences" = "user"."preferences" || jsonb_build_object('viewChoices', "kept"."choices")
FROM (
	SELECT "user_id", jsonb_build_object(
		'account', coalesce(jsonb_agg("entries") FILTER (WHERE "organization_id" IS NULL) -> 0, '{}'),
		'workspaces', coalesce(jsonb_object_agg("organization_id", "entries") FILTER (WHERE "organization_id" IS NOT NULL), '{}')
	) AS "choices"
	FROM (
		SELECT "user_id", "organization_id", jsonb_object_agg("key", jsonb_build_object(
			'id', "id",
			'value', "value",
			'updatedAt', to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
		)) AS "entries"
		FROM "account_view_choice"
		GROUP BY "user_id", "organization_id"
	) AS "placed"
	GROUP BY "user_id"
) AS "kept"
WHERE "user"."id" = "kept"."user_id" AND NOT "user"."preferences" ? 'viewChoices';
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "user" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" OR OLD."preferences" IS DISTINCT FROM NEW."preferences") EXECUTE FUNCTION "app_sync_user"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "account_view_choice_carried"() RETURNS trigger LANGUAGE plpgsql AS $account_view_choice_carried$
DECLARE
	choice jsonb;
BEGIN
	IF TG_OP = 'DELETE' THEN
		UPDATE "user" SET "preferences" = "preferences" #- (CASE WHEN OLD."organization_id" IS NULL
			THEN ARRAY['viewChoices', 'account', OLD."key"]
			ELSE ARRAY['viewChoices', 'workspaces', OLD."organization_id", OLD."key"]
		END)
		WHERE "id" = OLD."user_id";
		RETURN NULL;
	END IF;
	choice := jsonb_build_object(NEW."key", jsonb_build_object(
		'id', NEW."id",
		'value', NEW."value",
		'updatedAt', to_char(NEW."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	));
	UPDATE "user" SET "preferences" = "preferences" || jsonb_build_object('viewChoices',
		coalesce("preferences" -> 'viewChoices', '{}') || CASE WHEN NEW."organization_id" IS NULL
			THEN jsonb_build_object('account', coalesce("preferences" #> '{viewChoices,account}', '{}') || choice)
			ELSE jsonb_build_object('workspaces', coalesce("preferences" #> '{viewChoices,workspaces}', '{}') || jsonb_build_object(
				NEW."organization_id",
				coalesce("preferences" #> ARRAY['viewChoices', 'workspaces', NEW."organization_id"], '{}') || choice
			))
		END
	)
	WHERE "id" = NEW."user_id";
	RETURN NULL;
END
$account_view_choice_carried$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "account_view_choice_carried" AFTER INSERT OR UPDATE OR DELETE
ON "account_view_choice" FOR EACH ROW EXECUTE FUNCTION "account_view_choice_carried"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
