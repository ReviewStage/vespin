-- A repository deleted and created again takes a new GitHub id under the same name, which left two rows holding one name.
-- The row GitHub updated last is the repository now carrying the name: each other row is recorded in
-- "_cleanup_github_repository_dedupe" with its pull request moves, the moves go to the live id, and the row is deleted,
-- so the unique index builds. Both tables are written by GitHub's webhooks, so they are locked first, in the order a
-- repository's rename writes them, after GitLab's with_lock_retries
-- (https://docs.gitlab.com/development/migration_style_guide/#retry-mechanism-when-acquiring-database-locks):
-- under a short lock_timeout of its own, letting the locks go and backing off holding none between attempts.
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
			LOCK TABLE "github_repository", "agent_pull_request" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "_cleanup_github_repository_dedupe" (
	"id" bigint PRIMARY KEY,
	"full_name" text NOT NULL,
	"github_updated_at" timestamp with time zone NOT NULL,
	"live_id" bigint NOT NULL,
	"pull_request_moves" jsonb NOT NULL
);
--> statement-breakpoint
INSERT INTO "_cleanup_github_repository_dedupe" ("id", "full_name", "github_updated_at", "live_id", "pull_request_moves")
SELECT "ranked"."id", "ranked"."full_name", "ranked"."github_updated_at", "ranked"."live_id",
	coalesce((SELECT jsonb_agg(to_jsonb("move")) FROM "github_pull_request_move" AS "move" WHERE "move"."repository_id" = "ranked"."id"), '[]'::jsonb)
FROM (
	SELECT "id", "full_name", "github_updated_at",
		first_value("id") OVER (PARTITION BY lower("full_name") ORDER BY "github_updated_at" DESC, "id" DESC) AS "live_id"
	FROM "github_repository"
) AS "ranked"
WHERE "ranked"."id" <> "ranked"."live_id";
--> statement-breakpoint
INSERT INTO "github_pull_request_move" ("repository_id", "number", "head_ref", "head_sha", "moved_at", "overview_moved_at")
SELECT "stale"."live_id", "move"."number", "move"."head_ref", "move"."head_sha", "move"."moved_at", "move"."overview_moved_at"
FROM "github_pull_request_move" AS "move"
JOIN "_cleanup_github_repository_dedupe" AS "stale" ON "stale"."id" = "move"."repository_id"
ORDER BY "move"."moved_at" DESC
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM "github_pull_request_move" USING "_cleanup_github_repository_dedupe" AS "stale" WHERE "repository_id" = "stale"."id";
--> statement-breakpoint
DELETE FROM "github_repository" USING "_cleanup_github_repository_dedupe" AS "stale" WHERE "github_repository"."id" = "stale"."id";
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_pull_request_agent_repo_number_lower" ON "agent_pull_request" ("agent_id",lower("repository"),"number");--> statement-breakpoint
CREATE UNIQUE INDEX "github_repository_full_name_lower" ON "github_repository" (lower("full_name"));
