-- backfill: a Chief of Staff's weekday check-in made before it carried its preset is given it: an automation still named as it was made, on the same agent, aimed at its own member's Chief of Staff. A check-in its member renamed is left as it stands, and one already tagged is not read, so a second run writes nothing.
UPDATE "automation"
SET "preset" = 'chief-of-staff-check-in'
FROM "agent"
WHERE "automation"."preset" IS NULL
	AND "automation"."name" = 'Weekday check-in'
	AND "automation"."target_kind" = 'same-agent'
	AND "automation"."target_agent_id" = "agent"."id"
	AND "agent"."serves_user_id" = "automation"."user_id"
	AND "agent"."manager_role" = 'chief_of_staff';
