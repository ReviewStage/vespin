CREATE TABLE "sandbox_presence" (
	"sandbox_id" uuid,
	"kind" text,
	"holder" text,
	"beat_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sandbox_presence_pkey" PRIMARY KEY("sandbox_id","kind","holder")
);
--> statement-breakpoint
CREATE TABLE "sandbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"provider" text,
	"provider_ref" text NOT NULL CONSTRAINT "sandbox_provider_ref" UNIQUE,
	"kind" text NOT NULL,
	"organization_id" text,
	"user_id" text,
	"agent_id" uuid,
	"device_id" uuid,
	"state" text,
	"used_at" timestamp with time zone,
	"booting_since" timestamp with time zone,
	"release_attempted_at" timestamp with time zone,
	"delete_pending_since" timestamp with time zone,
	"desired_state" text,
	"started_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"session" text,
	"image_digest" text,
	"arch" text,
	"tags" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sandbox_kind" CHECK ("kind" in ('agent', 'workspace-source')),
	CONSTRAINT "sandbox_state" CHECK ("state" in ('live', 'releasing', 'released')),
	CONSTRAINT "sandbox_desired_state" CHECK ("desired_state" in ('creating', 'running', 'stopped', 'deleted'))
);
--> statement-breakpoint
CREATE INDEX "sandbox_organization" ON "sandbox" ("organization_id");--> statement-breakpoint
CREATE INDEX "sandbox_user" ON "sandbox" ("user_id");--> statement-breakpoint
CREATE INDEX "sandbox_agent" ON "sandbox" ("agent_id");--> statement-breakpoint
CREATE INDEX "sandbox_device" ON "sandbox" ("device_id");--> statement-breakpoint
ALTER TABLE "sandbox_presence" ADD CONSTRAINT "sandbox_presence_sandbox_id_sandbox_id_fkey" FOREIGN KEY ("sandbox_id") REFERENCES "sandbox"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sandbox" ADD CONSTRAINT "sandbox_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE SET NULL;