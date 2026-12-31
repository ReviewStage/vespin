-- no-transaction
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "agent"
			WHERE "id" > last_id AND "repository" IS NOT NULL AND "repository_id" IS NULL
			ORDER BY "id" LIMIT 500 FOR NO KEY UPDATE
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "agent" SET "repository_id" = "github_repository"."id"
		FROM "github_repository"
		WHERE "agent"."id" = ANY(batch) AND lower("github_repository"."full_name") = lower("agent"."repository");
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END $$;
--> statement-breakpoint
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "task"
			WHERE "id" > last_id AND "repository" IS NOT NULL AND "repository_id" IS NULL
			ORDER BY "id" LIMIT 500 FOR NO KEY UPDATE
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "task" SET "repository_id" = "github_repository"."id"
		FROM "github_repository"
		WHERE "task"."id" = ANY(batch) AND lower("github_repository"."full_name") = lower("task"."repository");
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END $$;
--> statement-breakpoint
UPDATE "agent_milestone" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("agent_milestone"."repository") AND "agent_milestone"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "agent_pull_request" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("agent_pull_request"."repository") AND "agent_pull_request"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "agent_repository" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("agent_repository"."repository") AND "agent_repository"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "github_mention_agent" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("github_mention_agent"."repository") AND "github_mention_agent"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "github_repository_read" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("github_repository_read"."repository") AND "github_repository_read"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "host_workspace_seed_failure" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("host_workspace_seed_failure"."repository") AND "host_workspace_seed_failure"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "origin_link" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("origin_link"."repository") AND "origin_link"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "pull_request_chapters" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("pull_request_chapters"."repository") AND "pull_request_chapters"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "red_pull_request_notice" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("red_pull_request_notice"."repository") AND "red_pull_request_notice"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "repository_pin" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("repository_pin"."repository") AND "repository_pin"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "workspace_drive_repository" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("workspace_drive_repository"."repository") AND "workspace_drive_repository"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "workspace_sandbox_script_run" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = lower("workspace_sandbox_script_run"."repository") AND "workspace_sandbox_script_run"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "automation" SET "repository_ids" = (
	SELECT CASE WHEN count(*) = count("github_repository"."id") THEN coalesce(array_agg("github_repository"."id" ORDER BY "listed"."place"), '{}') END
	FROM jsonb_array_elements_text("automation"."repositories") WITH ORDINALITY AS "listed"("name", "place")
	LEFT JOIN "github_repository" ON lower("github_repository"."full_name") = lower("listed"."name")
)
WHERE "repository_ids" IS NULL;
--> statement-breakpoint
UPDATE "host_workspace_seed" SET "repository_ids" = (
	SELECT CASE WHEN count(*) = count("github_repository"."id") THEN coalesce(array_agg("github_repository"."id" ORDER BY "listed"."place"), '{}') END
	FROM unnest("host_workspace_seed"."repositories") WITH ORDINALITY AS "listed"("name", "place")
	LEFT JOIN "github_repository" ON lower("github_repository"."full_name") = lower("listed"."name")
)
WHERE "repository_ids" IS NULL;
