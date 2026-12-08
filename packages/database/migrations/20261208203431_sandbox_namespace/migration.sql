ALTER TABLE "agent_session_sandbox" ADD COLUMN "namespace" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "base_snapshot" ADD COLUMN "namespace" text DEFAULT '';--> statement-breakpoint
ALTER TABLE "workspace_seed" ADD COLUMN "namespace" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "base_snapshot" DROP CONSTRAINT "base_snapshot_pkey";--> statement-breakpoint
ALTER TABLE "base_snapshot" ADD PRIMARY KEY ("provider","namespace","provision_hash","vcpus");--> statement-breakpoint
DROP INDEX "base_snapshot_provider_ready";--> statement-breakpoint
CREATE INDEX "base_snapshot_provider_ready" ON "base_snapshot" ("provider","namespace","state","ready_at");