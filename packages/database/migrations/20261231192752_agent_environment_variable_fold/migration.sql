-- "agent_environment_variable" is declared no longer, and this release reads and writes it nowhere, but the release
-- before it still does while this one migrates, so a trigger carries that release's saves and deletes over. The next
-- release's migration drops both.
-- Members cannot leave a manager until this commits: the old trigger function would clear only the old table's copy.
-- The copy runs within the attempt, because its foreign keys wait on an agent row that a save may hold while it waits
-- for these locks: the attempt then gives up, rather than deadlock with it.
-- A sealed value is bound to its organization, agent, and name, never its table or row id, so it moves as it is.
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
			LOCK TABLE "manager_member" IN SHARE MODE;
			LOCK TABLE "agent_environment_variable" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "workspace_environment_variable" IN ACCESS EXCLUSIVE MODE;
			DROP INDEX IF EXISTS "workspace_environment_variable_name";
			INSERT INTO "workspace_environment_variable" ("organization_id", "agent_id", "name", "key_version", "sealed_data_key", "sealed_value", "secret", "created_by", "updated_by", "created_at", "updated_at")
			SELECT "agent"."organization_id", "held"."agent_id", "held"."name", "held"."key_version", "held"."sealed_data_key", "held"."sealed_value", "held"."secret", "held"."created_by", "held"."updated_by", "held"."created_at", "held"."updated_at"
			FROM "agent_environment_variable" AS "held"
			INNER JOIN "agent" ON "agent"."id" = "held"."agent_id"
			ON CONFLICT ("organization_id", "agent_id", "name") DO NOTHING;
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
-- Only a save names "sealed_value": a rewrap of the data key, or a deleted account clearing "created_by", carries
-- nothing over, so neither puts an old value back over one this release has saved.
CREATE OR REPLACE FUNCTION "agent_environment_variable_mirror"() RETURNS trigger LANGUAGE plpgsql AS $agent_environment_variable_mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "workspace_environment_variable" WHERE "agent_id" = OLD."agent_id" AND "name" = OLD."name";
		RETURN NULL;
	END IF;
	INSERT INTO "workspace_environment_variable" AS "kept" ("organization_id", "agent_id", "name", "key_version", "sealed_data_key", "sealed_value", "secret", "created_by", "updated_by", "created_at", "updated_at")
	SELECT "agent"."organization_id", NEW."agent_id", NEW."name", NEW."key_version", NEW."sealed_data_key", NEW."sealed_value", NEW."secret", NEW."created_by", NEW."updated_by", NEW."created_at", NEW."updated_at"
	FROM "agent"
	WHERE "agent"."id" = NEW."agent_id"
	ON CONFLICT ("organization_id", "agent_id", "name") DO UPDATE SET
		"key_version" = EXCLUDED."key_version",
		"sealed_data_key" = EXCLUDED."sealed_data_key",
		"sealed_value" = EXCLUDED."sealed_value",
		"secret" = "kept"."secret" OR EXCLUDED."secret",
		"updated_by" = EXCLUDED."updated_by",
		"updated_at" = EXCLUDED."updated_at";
	RETURN NULL;
END
$agent_environment_variable_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "agent_environment_variable_mirror" AFTER INSERT OR DELETE OR UPDATE OF "sealed_value" ON "agent_environment_variable" FOR EACH ROW EXECUTE FUNCTION "agent_environment_variable_mirror"();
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
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
