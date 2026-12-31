-- Rows the triggers wrote since the last folder are kept, and gain only what they lack. "provider" stays null where
-- nothing recorded it: older sandboxes, and names minted at launch and then replaced by the id Instabox answered,
-- which "agent_sandbox" keeps as released. An id starting "m_" is Instabox's own.
INSERT INTO "sandbox" ("provider_ref", "provider", "organization_id", "user_id", "agent_id", "device_id", "created_at")
SELECT
	"named"."ref",
	CASE
		WHEN "host"."name" IS NOT NULL THEN 'host'
		WHEN "placed"."provider" IS NOT NULL THEN "placed"."provider"
		WHEN "named"."ref" LIKE 'm\_%' THEN 'instabox'
	END,
	coalesce("owner"."organization_id", "host"."organization_id", "agent"."organization_id"),
	CASE
		WHEN "owner"."sandbox_name" IS NOT NULL THEN "owner"."user_id"
		ELSE coalesce("host"."user_id", "agent"."user_id")
	END,
	coalesce("used"."agent_id", "placed"."agent_id", "owner"."agent_id"),
	"host"."device_id",
	coalesce("owner"."created_at", "host"."created_at", "used"."used_at", "placed"."recorded_at")
FROM (
	SELECT "sandbox_name" AS "ref" FROM "sandbox_owner"
	UNION SELECT "name" FROM "host_sandbox"
	UNION SELECT "sandbox_name" FROM "agent_sandbox"
	UNION SELECT "instance_id" FROM "agent_session_sandbox"
) AS "named"
LEFT JOIN "sandbox_owner" AS "owner" ON "owner"."sandbox_name" = "named"."ref"
LEFT JOIN "host_sandbox" AS "host" ON "host"."name" = "named"."ref"
LEFT JOIN "agent_sandbox" AS "used" ON "used"."sandbox_name" = "named"."ref"
LEFT JOIN (
	SELECT DISTINCT ON ("instance_id") "instance_id", "provider", "agent_id", "recorded_at"
	FROM "agent_session_sandbox" ORDER BY "instance_id", "recorded_at" DESC
) AS "placed" ON "placed"."instance_id" = "named"."ref"
LEFT JOIN "agent" ON "agent"."id" = coalesce("used"."agent_id", "placed"."agent_id")
ON CONFLICT ("provider_ref") DO UPDATE SET
	"provider" = coalesce("sandbox"."provider", EXCLUDED."provider"),
	"device_id" = coalesce("sandbox"."device_id", EXCLUDED."device_id");
--> statement-breakpoint
-- A row a trigger wrote from "agent_sandbox" alone takes its owner here, in a statement of its own, so an owner
-- recorded while the copy above ran is read rather than overwritten.
UPDATE "sandbox" SET
	"organization_id" = "owner"."organization_id",
	"user_id" = "owner"."user_id",
	"created_at" = "owner"."created_at"
FROM "sandbox_owner" AS "owner"
WHERE "owner"."sandbox_name" = "sandbox"."provider_ref"
	AND ("sandbox"."organization_id", "sandbox"."user_id", "sandbox"."created_at")
		IS DISTINCT FROM ("owner"."organization_id", "owner"."user_id", "owner"."created_at");
