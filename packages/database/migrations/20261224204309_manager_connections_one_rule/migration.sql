CREATE OR REPLACE FUNCTION "manager_member_left"() RETURNS trigger LANGUAGE plpgsql AS $manager_member_left$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "agent" WHERE "id" = OLD."agent_id" AND "visibility" = 'private') THEN
		RETURN NULL;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM "manager_member" WHERE "agent_id" = OLD."agent_id") THEN
		DELETE FROM "agent_environment_variable" WHERE "agent_id" = OLD."agent_id";
	END IF;
	IF OLD."role" = 'owner' THEN
		UPDATE "agent" SET "allowed_servers" = '[]'::jsonb WHERE "id" = OLD."agent_id" AND "allowed_servers" IS DISTINCT FROM '[]'::jsonb;
	END IF;
	RETURN NULL;
END
$manager_member_left$;
--> statement-breakpoint
UPDATE "agent" SET "allowed_servers" = '[]'::jsonb
WHERE "kind" = 'manager'
	AND "visibility" = 'private'
	AND "manager_role" IS DISTINCT FROM 'chief_of_staff'
	AND "allowed_servers" IS NULL;
