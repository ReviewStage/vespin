ALTER TABLE "workspace_seed" DROP CONSTRAINT "workspace_seed_pkey";--> statement-breakpoint
ALTER TABLE "workspace_seed" ADD PRIMARY KEY ("organization_id","provider","namespace");