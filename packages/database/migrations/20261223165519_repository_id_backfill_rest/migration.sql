-- vespin:online agent_milestone agent_pull_request agent_repository github_mention_agent github_repository_read host_workspace_seed_failure origin_link pull_request_chapters red_pull_request_notice repository_pin workspace_drive_repository workspace_sandbox_script_run automation host_workspace_seed
UPDATE "agent_milestone" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("agent_milestone"."repository") = "named"."name" AND "agent_milestone"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "agent_pull_request" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("agent_pull_request"."repository") = "named"."name" AND "agent_pull_request"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "agent_repository" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("agent_repository"."repository") = "named"."name" AND "agent_repository"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "github_mention_agent" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("github_mention_agent"."repository") = "named"."name" AND "github_mention_agent"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "github_repository_read" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("github_repository_read"."repository") = "named"."name" AND "github_repository_read"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "host_workspace_seed_failure" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("host_workspace_seed_failure"."repository") = "named"."name" AND "host_workspace_seed_failure"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "origin_link" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("origin_link"."repository") = "named"."name" AND "origin_link"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "pull_request_chapters" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("pull_request_chapters"."repository") = "named"."name" AND "pull_request_chapters"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "red_pull_request_notice" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("red_pull_request_notice"."repository") = "named"."name" AND "red_pull_request_notice"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "repository_pin" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("repository_pin"."repository") = "named"."name" AND "repository_pin"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "workspace_drive_repository" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("workspace_drive_repository"."repository") = "named"."name" AND "workspace_drive_repository"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "workspace_sandbox_script_run" SET "repository_id" = "named"."id"
FROM (
	SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
	FROM "github_repository"
	ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
) AS "named"
WHERE lower("workspace_sandbox_script_run"."repository") = "named"."name" AND "workspace_sandbox_script_run"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "automation" SET "repository_ids" = (
	SELECT CASE WHEN count(*) = count("named"."id") THEN coalesce(array_agg("named"."id" ORDER BY "listed"."place"), '{}') END
	FROM jsonb_array_elements_text("automation"."repositories") WITH ORDINALITY AS "listed"("name", "place")
	LEFT JOIN LATERAL (
		SELECT "id" FROM "github_repository"
		WHERE lower("full_name") = lower("listed"."name")
		ORDER BY "github_updated_at" DESC, "id" DESC
		LIMIT 1
	) AS "named" ON true
)
WHERE "repository_ids" IS NULL;
--> statement-breakpoint
UPDATE "host_workspace_seed" SET "repository_ids" = (
	SELECT CASE WHEN count(*) = count("named"."id") THEN coalesce(array_agg("named"."id" ORDER BY "listed"."place"), '{}') END
	FROM unnest("host_workspace_seed"."repositories") WITH ORDINALITY AS "listed"("name", "place")
	LEFT JOIN LATERAL (
		SELECT "id" FROM "github_repository"
		WHERE lower("full_name") = lower("listed"."name")
		ORDER BY "github_updated_at" DESC, "id" DESC
		LIMIT 1
	) AS "named" ON true
)
WHERE "repository_ids" IS NULL;
