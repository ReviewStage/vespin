-- no-transaction
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_organization_id_not_null";--> statement-breakpoint
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_organization_id_organization_id_fkey";
