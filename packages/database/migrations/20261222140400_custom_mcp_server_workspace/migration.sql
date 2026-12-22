CREATE UNIQUE INDEX IF NOT EXISTS "member_organization_user_unique" ON "member" ("organization_id","user_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION home_workspace_of(p_user_id text, p_except text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT m.organization_id
  FROM member m
  LEFT JOIN personal_workspace pw ON pw.organization_id = m.organization_id
  WHERE m.user_id = p_user_id AND (p_except IS NULL OR m.organization_id <> p_except)
  ORDER BY
    (SELECT max(a.created_at) FROM agent a WHERE a.organization_id = m.organization_id AND a.user_id = m.user_id) DESC NULLS LAST,
    (pw.organization_id IS NOT NULL) ASC,
    m.created_at ASC
  LIMIT 1
$$;--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ADD COLUMN "sealed_server_id" uuid;--> statement-breakpoint
UPDATE "custom_mcp_server" SET "sealed_server_id" = "id";--> statement-breakpoint
UPDATE "custom_mcp_server" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
DELETE FROM "custom_mcp_server" WHERE "organization_id" IS NULL;--> statement-breakpoint
DROP INDEX "custom_mcp_server_user_name_idx";--> statement-breakpoint
INSERT INTO "custom_mcp_server" (
  "id", "user_id", "organization_id", "name", "url", "auth", "status",
  "key_version", "sealed_data_key", "sealed_credential", "sealed_server_id",
  "tools", "tools_listed_at", "created_at", "updated_at"
)
SELECT
  gen_random_uuid(), s."user_id", m."organization_id", s."name", s."url", s."auth", s."status",
  s."key_version", s."sealed_data_key", s."sealed_credential", s."sealed_server_id",
  s."tools", s."tools_listed_at", s."created_at", s."updated_at"
FROM "custom_mcp_server" s
JOIN "member" m ON m."user_id" = s."user_id" AND m."organization_id" <> s."organization_id"
WHERE s."auth" IN ('none', 'header');--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ALTER COLUMN "sealed_server_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "custom_mcp_server_workspace_user_name_idx" ON "custom_mcp_server" ("organization_id","user_id","name");--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ADD CONSTRAINT "custom_mcp_server_member_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "member"("organization_id","user_id") ON DELETE CASCADE;
