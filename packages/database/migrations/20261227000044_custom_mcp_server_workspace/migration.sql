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
