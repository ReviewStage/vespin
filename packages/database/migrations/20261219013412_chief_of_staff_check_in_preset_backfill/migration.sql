UPDATE "automation"
SET "preset" = 'chief-of-staff-check-in'
FROM "agent"
WHERE "automation"."preset" IS NULL
	AND "automation"."name" = 'Weekday check-in'
	AND "automation"."target_kind" = 'same-agent'
	AND "automation"."target_agent_id" = "agent"."id"
	AND "agent"."serves_user_id" = "automation"."user_id"
	AND "agent"."manager_role" = 'chief_of_staff';
