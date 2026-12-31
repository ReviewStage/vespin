-- Every table that names a sandbox is mirrored into "sandbox" by a trigger, so the deployment that serves until this
-- build is promoted is mirrored too. The new keys and triggers lock the tables below, so all are taken first, letting
-- go and backing off between attempts. The next folder copies the rows that stand.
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
			LOCK TABLE "user", "organization", "agent", "device", "host_sandbox", "agent_sandbox", "agent_session_sandbox", "sandbox_owner" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "sandbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"provider" text,
	"provider_ref" text NOT NULL CONSTRAINT "sandbox_provider_ref" UNIQUE,
	"user_id" text,
	"agent_id" uuid,
	"device_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "sandbox_organization" ON "sandbox" ("organization_id");--> statement-breakpoint
CREATE INDEX "sandbox_user" ON "sandbox" ("user_id") WHERE "user_id" is not null;--> statement-breakpoint
CREATE INDEX "sandbox_agent" ON "sandbox" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX "sandbox_device" ON "sandbox" ("device_id") WHERE "device_id" is not null;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE SET NULL;
--> statement-breakpoint
-- "sandbox_owner" says who pays, so its workspace and member win over the agent's, which may since have changed.
CREATE FUNCTION "sandbox_identity_mirror"() RETURNS trigger LANGUAGE plpgsql AS $sandbox_identity_mirror$
BEGIN
	IF TG_TABLE_NAME = 'sandbox_owner' THEN
		INSERT INTO "sandbox" ("provider_ref", "organization_id", "user_id", "agent_id", "created_at")
		VALUES (NEW."sandbox_name", NEW."organization_id", NEW."user_id", NEW."agent_id", NEW."created_at")
		ON CONFLICT ("provider_ref") DO UPDATE SET
			"organization_id" = EXCLUDED."organization_id",
			"user_id" = EXCLUDED."user_id",
			"agent_id" = coalesce(EXCLUDED."agent_id", "sandbox"."agent_id"),
			"created_at" = EXCLUDED."created_at";
	ELSIF TG_TABLE_NAME = 'host_sandbox' THEN
		INSERT INTO "sandbox" ("provider_ref", "provider", "organization_id", "user_id", "device_id", "created_at")
		VALUES (NEW."name", 'host', NEW."organization_id", NEW."user_id", NEW."device_id", NEW."created_at")
		ON CONFLICT ("provider_ref") DO UPDATE SET
			"provider" = 'host',
			"organization_id" = EXCLUDED."organization_id",
			"user_id" = EXCLUDED."user_id",
			"device_id" = EXCLUDED."device_id";
	ELSIF TG_TABLE_NAME = 'agent_session_sandbox' THEN
		INSERT INTO "sandbox" ("provider_ref", "provider", "organization_id", "user_id", "agent_id", "created_at")
		SELECT NEW."instance_id", NEW."provider", "organization_id", "user_id", "id", NEW."recorded_at"
		FROM "agent" WHERE "id" = NEW."agent_id"
		ON CONFLICT ("provider_ref") DO UPDATE SET "provider" = EXCLUDED."provider", "agent_id" = EXCLUDED."agent_id"
		WHERE ("sandbox"."provider", "sandbox"."agent_id") IS DISTINCT FROM (EXCLUDED."provider", EXCLUDED."agent_id");
	ELSE
		INSERT INTO "sandbox" ("provider_ref", "organization_id", "user_id", "agent_id", "created_at")
		SELECT NEW."sandbox_name", "organization_id", "user_id", "id", NEW."used_at"
		FROM "agent" WHERE "id" = NEW."agent_id"
		ON CONFLICT ("provider_ref") DO UPDATE SET "agent_id" = EXCLUDED."agent_id"
		WHERE "sandbox"."agent_id" IS DISTINCT FROM EXCLUDED."agent_id";
	END IF;
	RETURN NULL;
END
$sandbox_identity_mirror$;
--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_mirror" AFTER INSERT ON "sandbox_owner" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_mirror"();--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_mirror" AFTER INSERT OR UPDATE OF "device_id" ON "host_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_mirror"();--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_mirror" AFTER INSERT OR UPDATE OF "agent_id", "instance_id", "provider" ON "agent_session_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_mirror"();--> statement-breakpoint
CREATE TRIGGER "sandbox_identity_mirror" AFTER INSERT OR UPDATE OF "agent_id" ON "agent_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_identity_mirror"();
