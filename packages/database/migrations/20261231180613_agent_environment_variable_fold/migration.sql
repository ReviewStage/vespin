-- "agent_environment_variable" is declared no longer, and this release reads and writes it nowhere, but the release
-- before it still does while this one migrates. The next release's migration drops it.
-- Members cannot leave a manager until this commits: the old trigger function would clear only the old table's copy.
LOCK TABLE "manager_member" IN SHARE MODE;
--> statement-breakpoint
DROP INDEX IF EXISTS "workspace_environment_variable_name";
--> statement-breakpoint
-- A sealed value is bound to its organization, agent, and name, never its table or row id, so it moves as it is.
INSERT INTO "workspace_environment_variable" ("organization_id", "agent_id", "name", "key_version", "sealed_data_key", "sealed_value", "secret", "created_by", "updated_by", "created_at", "updated_at")
SELECT "agent"."organization_id", "held"."agent_id", "held"."name", "held"."key_version", "held"."sealed_data_key", "held"."sealed_value", "held"."secret", "held"."created_by", "held"."updated_by", "held"."created_at", "held"."updated_at"
FROM "agent_environment_variable" AS "held"
INNER JOIN "agent" ON "agent"."id" = "held"."agent_id"
ON CONFLICT ("organization_id", "agent_id", "name") DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "manager_member_left"() RETURNS trigger LANGUAGE plpgsql AS $manager_member_left$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "agent" WHERE "id" = OLD."agent_id")
		OR EXISTS (SELECT 1 FROM "manager_everyone" WHERE "agent_id" = OLD."agent_id") THEN
		RETURN NULL;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM "manager_member" WHERE "agent_id" = OLD."agent_id") THEN
		DELETE FROM "workspace_environment_variable" WHERE "agent_id" = OLD."agent_id";
		DELETE FROM "agent_environment_variable" WHERE "agent_id" = OLD."agent_id";
	END IF;
	IF OLD."role" = 'owner' THEN
		UPDATE "agent" SET "allowed_servers" = NULL WHERE "id" = OLD."agent_id" AND "allowed_servers" IS NOT NULL;
	END IF;
	RETURN NULL;
END
$manager_member_left$;
