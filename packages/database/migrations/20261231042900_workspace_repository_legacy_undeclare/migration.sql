-- "workspace_token_repository", "workspace_unchecked_app_repository" and "workspace_repository_setup" are no longer declared or written. They stand one deployment longer, because the deployment before this one still writes them while this one builds.
-- This is the SQL of 20261231041500 again, for what the release before that one wrote to the old tables alone while it was being replaced.
-- The lock comes first, because every live write of these facts starts at "workspace_repository": one that committed between the read and the upsert would be overwritten with what stood before it.
LOCK TABLE "workspace_repository" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
WITH "fact" AS (
	SELECT "organization_id", lower("repository") AS "name", "added_by_user_id" AS "token_by", "added_at" AS "token_at", NULL::timestamptz AS "unchecked_at", NULL::text AS "setup", NULL::timestamptz AS "setup_at", NULL::text AS "archive" FROM "workspace_token_repository"
	UNION ALL
	SELECT "organization_id", lower("repository"), NULL, NULL, "unchecked_at", NULL, NULL, NULL FROM "workspace_unchecked_app_repository"
	UNION ALL
	SELECT "organization_id", lower("repository"), NULL, NULL, NULL, CASE WHEN "kind" = 'setup' THEN "script" END, CASE WHEN "kind" = 'setup' THEN "updated_at" END, CASE WHEN "kind" = 'archive' THEN "script" END FROM "workspace_repository_setup"
	UNION ALL
	SELECT "organization_id", lower("repository"), NULL, NULL, NULL, NULL, NULL, NULL FROM "workspace_repository_run_action"
)
INSERT INTO "workspace_repository" ("organization_id", "github_repository_id", "token_added_by_user_id", "token_added_at", "app_unchecked_at", "setup_script", "setup_updated_at", "archive_script")
SELECT "fact"."organization_id", "named"."id", max("token_by"), max("token_at"), max("unchecked_at"), max("setup"), max("setup_at"), max("archive")
FROM "fact" JOIN "github_repository" "named" ON lower("named"."full_name") = "fact"."name"
GROUP BY "fact"."organization_id", "named"."id"
ORDER BY "fact"."organization_id", "named"."id"
ON CONFLICT ("organization_id", "github_repository_id") DO UPDATE SET
	"token_added_by_user_id" = excluded."token_added_by_user_id",
	"token_added_at" = excluded."token_added_at",
	"app_unchecked_at" = excluded."app_unchecked_at",
	"setup_script" = excluded."setup_script",
	"setup_updated_at" = excluded."setup_updated_at",
	"archive_script" = excluded."archive_script";
--> statement-breakpoint
UPDATE "workspace_repository_run_action" "action" SET "workspace_repository_id" = "home"."id"
FROM "workspace_repository" "home" JOIN "github_repository" "named" ON "named"."id" = "home"."github_repository_id"
WHERE lower("named"."full_name") = lower("action"."repository")
	AND "home"."organization_id" = "action"."organization_id"
	AND "action"."workspace_repository_id" IS DISTINCT FROM "home"."id";
--> statement-breakpoint
-- That release also checked a repository again by deleting its unchecked row, which the insert above cannot see.
UPDATE "workspace_repository" "home" SET "app_unchecked_at" = NULL
FROM "github_repository" "named"
WHERE "named"."id" = "home"."github_repository_id"
	AND "home"."app_checked_at" IS NOT NULL
	AND "home"."app_unchecked_at" IS NOT NULL
	AND NOT EXISTS (
		SELECT 1 FROM "workspace_unchecked_app_repository" "unchecked"
		WHERE "unchecked"."organization_id" = "home"."organization_id"
			AND lower("unchecked"."repository") = lower("named"."full_name")
	);
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_repository_setup";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_repository_setup";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_workspace_repository_setup"();
