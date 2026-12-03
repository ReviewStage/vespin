-- An agent's part (`manager_role`) and the member it serves (`serves_user_id`) are fixed at its insert, so no row a member
-- could read ever becomes another member's Chief of Staff, which a live read never answers gone to them (`withheld`): an
-- update that changes either is refused, by the store or a migration alike. Note that a deleted member's Chief of Staff
-- leaves with them by its foreign key's cascade, a delete, which this never sees. The one conversion before this
-- (`20261202024301_chief_of_staff_conversion`) is healed by the live reads (`WithheldHealedAt`).
CREATE FUNCTION "agent_role_fixed"() RETURNS trigger LANGUAGE plpgsql AS $agent_role_fixed$
BEGIN
	RAISE EXCEPTION 'agent %: manager_role and serves_user_id are fixed at insert', OLD."id"
		USING ERRCODE = 'check_violation';
END
$agent_role_fixed$;
--> statement-breakpoint
CREATE TRIGGER "agent_role_fixed" BEFORE UPDATE OF "manager_role", "serves_user_id" ON "agent" FOR EACH ROW
	WHEN (OLD."manager_role" IS DISTINCT FROM NEW."manager_role" OR OLD."serves_user_id" IS DISTINCT FROM NEW."serves_user_id")
	EXECUTE FUNCTION "agent_role_fixed"();
