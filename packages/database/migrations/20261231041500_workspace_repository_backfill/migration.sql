-- Safe to run again: the old tables are still written beside "workspace_repository", and this brings it level
-- with them. They are locked first, so a write that lands meanwhile is not undone by an older read of it.
LOCK TABLE "workspace_token_repository", "workspace_unchecked_app_repository", "workspace_repository_setup", "workspace_repository_run_action" IN SHARE ROW EXCLUSIVE MODE;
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
