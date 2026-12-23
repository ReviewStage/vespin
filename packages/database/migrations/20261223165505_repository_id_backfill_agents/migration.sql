UPDATE "agent" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("agent"."repository") = "named"."name" AND "agent"."repository_id" IS NULL;
