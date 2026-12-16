ALTER TABLE "workspace_drive_repository" ADD COLUMN "provider" text;--> statement-breakpoint
ALTER TABLE "workspace_drive_repository" ADD COLUMN "namespace" text DEFAULT '';--> statement-breakpoint
UPDATE "workspace_drive_repository" SET
	"provider" = coalesce((
		SELECT "workspace_seed"."provider" FROM "workspace_seed"
		WHERE "workspace_seed"."organization_id" = "workspace_drive_repository"."organization_id"
		ORDER BY "workspace_seed"."built_at" DESC
		LIMIT 1
	), 'vercel'),
	"namespace" = coalesce((
		SELECT "workspace_seed"."namespace" FROM "workspace_seed"
		WHERE "workspace_seed"."organization_id" = "workspace_drive_repository"."organization_id"
		ORDER BY "workspace_seed"."built_at" DESC
		LIMIT 1
	), '');--> statement-breakpoint
ALTER TABLE "workspace_drive_repository" DROP CONSTRAINT "workspace_drive_repository_pkey";--> statement-breakpoint
ALTER TABLE "workspace_drive_repository" ADD PRIMARY KEY ("organization_id","provider","namespace","repository");
