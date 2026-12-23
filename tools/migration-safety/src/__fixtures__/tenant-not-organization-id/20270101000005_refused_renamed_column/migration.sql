CREATE TABLE "note" ("tenant_id" text, "created_at" timestamp with time zone DEFAULT now() NOT NULL);
ALTER TABLE "note" RENAME COLUMN "tenant_id" TO "workspace_id";
