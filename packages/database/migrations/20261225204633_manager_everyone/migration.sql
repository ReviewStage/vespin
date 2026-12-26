CREATE TABLE "manager_everyone" (
	"agent_id" uuid PRIMARY KEY
);
--> statement-breakpoint
ALTER TABLE "manager_everyone" ADD CONSTRAINT "manager_everyone_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
-- Keeps the entry in step with the flag for every writer, the release still serving while this migrates included. A Chief
-- of Staff never has one, whatever its flag says.
CREATE FUNCTION "manager_everyone_kept"() RETURNS trigger LANGUAGE plpgsql AS $manager_everyone_kept$
BEGIN
	IF NEW."visibility" = 'public' AND NEW."manager_role" IS DISTINCT FROM 'chief_of_staff' THEN
		INSERT INTO "manager_everyone" ("agent_id") VALUES (NEW."id") ON CONFLICT DO NOTHING;
	ELSE
		DELETE FROM "manager_everyone" WHERE "agent_id" = NEW."id";
	END IF;
	RETURN NULL;
END
$manager_everyone_kept$;
--> statement-breakpoint
CREATE TRIGGER "manager_everyone_kept" AFTER INSERT OR UPDATE OF "kind", "manager_role", "visibility" ON "agent" FOR EACH ROW
	WHEN (NEW."kind" = 'manager')
	EXECUTE FUNCTION "manager_everyone_kept"();
--> statement-breakpoint
INSERT INTO "manager_everyone" ("agent_id")
	SELECT "id" FROM "agent"
	WHERE "kind" = 'manager' AND "visibility" = 'public' AND "manager_role" IS DISTINCT FROM 'chief_of_staff'
	ON CONFLICT DO NOTHING;
