-- "sandbox_id" is filled by a trigger, so the deployment that serves until this build is promoted fills it too. All
-- five tables are taken first, letting go and backing off between attempts. The keys are left NOT VALID: the next
-- folder fills the rows that stand, builds the indexes and checks the keys.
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
			LOCK TABLE "agent_sandbox", "agent_session_sandbox", "host_sandbox", "sandbox_owner", "sandbox" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "agent_sandbox" ADD COLUMN "sandbox_id" uuid;
--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD COLUMN "sandbox_id" uuid;
--> statement-breakpoint
ALTER TABLE "host_sandbox" ADD COLUMN "sandbox_id" uuid;
--> statement-breakpoint
ALTER TABLE "sandbox_owner" ADD COLUMN "sandbox_id" uuid;
--> statement-breakpoint
ALTER TABLE "agent_sandbox" ADD CONSTRAINT "agent_sandbox_sandbox_id_sandbox_id_fkey" FOREIGN KEY ("sandbox_id") REFERENCES "sandbox"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD CONSTRAINT "agent_session_sandbox_sandbox_id_sandbox_id_fkey" FOREIGN KEY ("sandbox_id") REFERENCES "sandbox"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
ALTER TABLE "host_sandbox" ADD CONSTRAINT "host_sandbox_sandbox_id_sandbox_id_fkey" FOREIGN KEY ("sandbox_id") REFERENCES "sandbox"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
ALTER TABLE "sandbox_owner" ADD CONSTRAINT "sandbox_owner_sandbox_id_sandbox_id_fkey" FOREIGN KEY ("sandbox_id") REFERENCES "sandbox"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
-- A row's key needs its "sandbox" row first, so this inserts one where none stands. It never changes one that does,
-- since it also runs for an insert that then conflicts: "sandbox_identity_mirror" does that once the row is written.
CREATE FUNCTION "sandbox_identity_link"() RETURNS trigger LANGUAGE plpgsql AS $sandbox_identity_link$
DECLARE
	ref text := CASE TG_TABLE_NAME
		WHEN 'host_sandbox' THEN to_jsonb(NEW) ->> 'name'
		WHEN 'agent_session_sandbox' THEN to_jsonb(NEW) ->> 'instance_id'
		ELSE to_jsonb(NEW) ->> 'sandbox_name'
	END;
BEGIN
	SELECT "id" INTO NEW."sandbox_id" FROM "sandbox" WHERE "provider_ref" = ref;
	IF FOUND THEN
		RETURN NEW;
	END IF;
	IF TG_TABLE_NAME = 'sandbox_owner' THEN
		INSERT INTO "sandbox" ("provider_ref", "organization_id", "user_id", "agent_id", "created_at")
		VALUES (ref, NEW."organization_id", NEW."user_id", NEW."agent_id", NEW."created_at")
		ON CONFLICT ("provider_ref") DO NOTHING;
	ELSIF TG_TABLE_NAME = 'host_sandbox' THEN
		INSERT INTO "sandbox" ("provider_ref", "provider", "organization_id", "user_id", "device_id", "created_at")
		VALUES (ref, 'host', NEW."organization_id", NEW."user_id", NEW."device_id", NEW."created_at")
		ON CONFLICT ("provider_ref") DO NOTHING;
	ELSIF TG_TABLE_NAME = 'agent_session_sandbox' THEN
		INSERT INTO "sandbox" ("provider_ref", "provider", "organization_id", "user_id", "agent_id", "created_at")
		SELECT ref, NEW."provider", "organization_id", "user_id", "id", NEW."recorded_at"
		FROM "agent" WHERE "id" = NEW."agent_id"
		ON CONFLICT ("provider_ref") DO NOTHING;
	ELSE
		INSERT INTO "sandbox" ("provider_ref", "organization_id", "user_id", "agent_id", "created_at")
		SELECT ref, "organization_id", "user_id", "id", NEW."used_at"
		FROM "agent" WHERE "id" = NEW."agent_id"
		ON CONFLICT ("provider_ref") DO NOTHING;
	END IF;
	SELECT "id" INTO NEW."sandbox_id" FROM "sandbox" WHERE "provider_ref" = ref;
	RETURN NEW;
END
$sandbox_identity_link$;
--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_link" BEFORE INSERT ON "agent_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_link"();
--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_link" BEFORE INSERT OR UPDATE OF "instance_id" ON "agent_session_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_link"();
--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_link" BEFORE INSERT ON "host_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_link"();
--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_link" BEFORE INSERT ON "sandbox_owner" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_link"();
