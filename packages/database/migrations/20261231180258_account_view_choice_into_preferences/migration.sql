-- "account_view_choice" is declared no longer: its rows move into "user"."preferences" under "viewChoices", and this
-- release reads and writes them only there. The release before it still reads the table while this one migrates, so
-- the next release's migration drops it (apps/web/server/README.md, "Dropping a column").
-- The table is no longer synced, so its capture goes now. Dropping a trigger locks the table until this commits, so
-- the copy below misses no write committed before it.
DROP TRIGGER IF EXISTS "app_sync_update" ON "account_view_choice";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "account_view_choice";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_account_view_choice"();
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
