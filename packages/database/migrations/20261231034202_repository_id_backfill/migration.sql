-- no-transaction
-- The ReviewStage organization became stageinc on GitHub, and the relabel in github-repositories.ts
-- does not cover every table here, so rows that kept the old name are matched to the new one.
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
		WHERE "agent"."id" = ANY(batch) AND lower("github_repository"."full_name") = regexp_replace(lower("agent"."repository"), '^reviewstage/', 'stageinc/');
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
		WHERE "task"."id" = ANY(batch) AND lower("github_repository"."full_name") = regexp_replace(lower("task"."repository"), '^reviewstage/', 'stageinc/');
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END $$;
--> statement-breakpoint
UPDATE "agent_milestone" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("agent_milestone"."repository"), '^reviewstage/', 'stageinc/') AND "agent_milestone"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "agent_pull_request" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("agent_pull_request"."repository"), '^reviewstage/', 'stageinc/') AND "agent_pull_request"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "agent_repository" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("agent_repository"."repository"), '^reviewstage/', 'stageinc/') AND "agent_repository"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "github_mention_agent" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("github_mention_agent"."repository"), '^reviewstage/', 'stageinc/') AND "github_mention_agent"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "github_repository_read" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("github_repository_read"."repository"), '^reviewstage/', 'stageinc/') AND "github_repository_read"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "host_workspace_seed_failure" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("host_workspace_seed_failure"."repository"), '^reviewstage/', 'stageinc/') AND "host_workspace_seed_failure"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "origin_link" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("origin_link"."repository"), '^reviewstage/', 'stageinc/') AND "origin_link"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "pull_request_chapters" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("pull_request_chapters"."repository"), '^reviewstage/', 'stageinc/') AND "pull_request_chapters"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "red_pull_request_notice" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("red_pull_request_notice"."repository"), '^reviewstage/', 'stageinc/') AND "red_pull_request_notice"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "repository_pin" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("repository_pin"."repository"), '^reviewstage/', 'stageinc/') AND "repository_pin"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "workspace_drive_repository" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("workspace_drive_repository"."repository"), '^reviewstage/', 'stageinc/') AND "workspace_drive_repository"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "workspace_sandbox_script_run" SET "repository_id" = "github_repository"."id"
FROM "github_repository"
WHERE lower("github_repository"."full_name") = regexp_replace(lower("workspace_sandbox_script_run"."repository"), '^reviewstage/', 'stageinc/') AND "workspace_sandbox_script_run"."repository_id" IS NULL;
--> statement-breakpoint
UPDATE "automation" SET "repository_ids" = (
	SELECT CASE WHEN count(*) = count("github_repository"."id") THEN coalesce(array_agg("github_repository"."id" ORDER BY "listed"."place"), '{}') END
	FROM jsonb_array_elements_text("automation"."repositories") WITH ORDINALITY AS "listed"("name", "place")
	LEFT JOIN "github_repository" ON lower("github_repository"."full_name") = regexp_replace(lower("listed"."name"), '^reviewstage/', 'stageinc/')
)
WHERE "repository_ids" IS NULL;
--> statement-breakpoint
UPDATE "host_workspace_seed" SET "repository_ids" = (
	SELECT CASE WHEN count(*) = count("github_repository"."id") THEN coalesce(array_agg("github_repository"."id" ORDER BY "listed"."place"), '{}') END
	FROM unnest("host_workspace_seed"."repositories") WITH ORDINALITY AS "listed"("name", "place")
	LEFT JOIN "github_repository" ON lower("github_repository"."full_name") = regexp_replace(lower("listed"."name"), '^reviewstage/', 'stageinc/')
)
WHERE "repository_ids" IS NULL;
