-- Each of an agent's repositories records how it was reached, as "agent"."github_access" does for its first, which
-- the trigger copies to position 0. The trigger comes first: replacing it holds off writes to "agent" until this
-- commits, so no start waits on "agent_repository" while this waits on it, and the backfill misses none.
CREATE OR REPLACE FUNCTION "agent_primary_repository"() RETURNS trigger LANGUAGE plpgsql AS $agent_primary_repository$
BEGIN
	IF NEW."repository" IS NULL THEN
		DELETE FROM "agent_repository" WHERE "agent_id" = NEW."id" AND "position" = 0;
	ELSE
		INSERT INTO "agent_repository" ("agent_id", "position", "repository", "base_branch", "head_branch", "github_access")
		VALUES (NEW."id", 0, NEW."repository", NEW."start_branch", NEW."branch", NEW."github_access")
		ON CONFLICT ("agent_id", "position") DO UPDATE SET
			"repository" = EXCLUDED."repository",
			"base_branch" = EXCLUDED."base_branch",
			"head_branch" = EXCLUDED."head_branch",
			"github_access" = EXCLUDED."github_access";
	END IF;
	RETURN NULL;
END
$agent_primary_repository$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "agent_primary_repository"
	AFTER INSERT OR UPDATE OF "repository", "start_branch", "branch", "github_access" ON "agent"
	FOR EACH ROW EXECUTE FUNCTION "agent_primary_repository"();
--> statement-breakpoint
ALTER TABLE "agent_repository" ADD COLUMN IF NOT EXISTS "github_access" text DEFAULT 'app' NOT NULL;
--> statement-breakpoint
UPDATE "agent_repository"
SET "github_access" = "agent"."github_access"
FROM "agent"
WHERE "agent"."id" = "agent_repository"."agent_id"
	AND "agent_repository"."position" = 0
	AND "agent_repository"."github_access" <> "agent"."github_access";
