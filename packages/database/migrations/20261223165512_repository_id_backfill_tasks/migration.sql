UPDATE "task" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("task"."repository") = "named"."name" AND "task"."repository_id" IS NULL;
