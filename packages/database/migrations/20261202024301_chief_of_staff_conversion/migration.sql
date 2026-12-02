-- The two Managers its members made by hand as their own Chiefs of Staff, before there were any, become those members'
-- Chiefs of Staff in place, their conversations and history kept: Dean's (02ef6f9b…) and Charles' (a3c6bcef…). Each is
-- marked as serving the member who owns it, takes the fixed name, and is brought back where it stood archived, since a
-- Chief of Staff never is. One is converted only where it is still a Manager on no task, not yet any member's Chief
-- of Staff, and its owner has no Chief of Staff in its workspace, so a database without these rows, or one where this
-- already ran, changes nothing. Note that each is its own statement, so the second reads what the first wrote.
UPDATE "agent" SET "manager_role" = 'chief_of_staff', "serves_user_id" = "user_id", "title" = 'Chief of Staff', "archived_at" = NULL, "archived_by" = NULL
WHERE "id" = '02ef6f9b-df68-4045-997e-a89a9828c95f' AND "kind" = 'manager' AND "task_id" IS NULL AND "manager_role" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "agent" AS "served"
    WHERE "served"."organization_id" = "agent"."organization_id" AND "served"."serves_user_id" = "agent"."user_id" AND "served"."manager_role" = 'chief_of_staff'
  );
--> statement-breakpoint
UPDATE "agent" SET "manager_role" = 'chief_of_staff', "serves_user_id" = "user_id", "title" = 'Chief of Staff', "archived_at" = NULL, "archived_by" = NULL
WHERE "id" = 'a3c6bcef-9f16-4526-aafb-af180debeb45' AND "kind" = 'manager' AND "task_id" IS NULL AND "manager_role" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "agent" AS "served"
    WHERE "served"."organization_id" = "agent"."organization_id" AND "served"."serves_user_id" = "agent"."user_id" AND "served"."manager_role" = 'chief_of_staff'
  );
