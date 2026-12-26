-- An agent's first repository becomes its "agent_repository" row at position 0, which every read now takes. While
-- "agent" keeps the old columns, this trigger copies each write of them, so an agent the previous deployment starts
-- or moves during the deploy has its row too. It leaves with the columns. Creating it locks out writes to "agent"
-- until this migration commits, so the backfill below misses none.
CREATE OR REPLACE FUNCTION "agent_primary_repository"() RETURNS trigger LANGUAGE plpgsql AS $agent_primary_repository$
BEGIN
	IF NEW."repository" IS NULL THEN
		DELETE FROM "agent_repository" WHERE "agent_id" = NEW."id" AND "position" = 0;
	ELSE
		INSERT INTO "agent_repository" ("agent_id", "position", "repository", "base_branch", "head_branch")
		VALUES (NEW."id", 0, NEW."repository", NEW."start_branch", NEW."branch")
		ON CONFLICT ("agent_id", "position") DO UPDATE SET
			"repository" = EXCLUDED."repository",
			"base_branch" = EXCLUDED."base_branch",
			"head_branch" = EXCLUDED."head_branch";
	END IF;
	RETURN NULL;
END
$agent_primary_repository$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "agent_primary_repository"
	AFTER INSERT OR UPDATE OF "repository", "start_branch", "branch" ON "agent"
	FOR EACH ROW EXECUTE FUNCTION "agent_primary_repository"();
--> statement-breakpoint
INSERT INTO "agent_repository" ("agent_id", "position", "repository", "base_branch", "head_branch")
SELECT "id", 0, "repository", "start_branch", "branch"
FROM "agent"
WHERE "repository" IS NOT NULL
ON CONFLICT ("agent_id", "position") DO UPDATE SET
	"repository" = EXCLUDED."repository",
	"base_branch" = EXCLUDED."base_branch",
	"head_branch" = EXCLUDED."head_branch";
