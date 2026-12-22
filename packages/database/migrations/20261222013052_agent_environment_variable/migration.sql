CREATE TABLE "agent_environment_variable" (
	"agent_id" uuid,
	"name" text,
	"key_version" integer NOT NULL,
	"sealed_data_key" text NOT NULL,
	"sealed_value" text NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_environment_variable_pkey" PRIMARY KEY("agent_id","name")
);
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "allowed_servers" jsonb;--> statement-breakpoint
ALTER TABLE "agent_environment_variable" ADD CONSTRAINT "agent_environment_variable_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_environment_variable" ADD CONSTRAINT "agent_environment_variable_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "agent_environment_variable" ADD CONSTRAINT "agent_environment_variable_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;
--> statement-breakpoint
-- A private Manager's secrets go with its last member, and its allowed servers with the owner who allowed them, however the
-- member row is deleted: by leaving, or by an account's foreign key cascade.
CREATE FUNCTION "manager_member_left"() RETURNS trigger LANGUAGE plpgsql AS $manager_member_left$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "manager_member" WHERE "agent_id" = OLD."agent_id") THEN
		DELETE FROM "agent_environment_variable" WHERE "agent_id" = OLD."agent_id";
	END IF;
	IF OLD."role" = 'owner' THEN
		UPDATE "agent" SET "allowed_servers" = NULL WHERE "id" = OLD."agent_id" AND "allowed_servers" IS NOT NULL;
	END IF;
	RETURN NULL;
END
$manager_member_left$;
--> statement-breakpoint
CREATE TRIGGER "manager_member_left" AFTER DELETE ON "manager_member" FOR EACH ROW EXECUTE FUNCTION "manager_member_left"();
