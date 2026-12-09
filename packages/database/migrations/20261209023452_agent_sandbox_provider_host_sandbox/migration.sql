CREATE TABLE "host_sandbox" (
	"name" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"device_id" uuid NOT NULL,
	"organization_id" text,
	"kind" text NOT NULL,
	"tags" jsonb DEFAULT '{}' NOT NULL,
	"image_digest" text NOT NULL,
	"arch" text NOT NULL,
	"desired_state" text NOT NULL,
	"last_used_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent" ADD COLUMN "sandbox_provider" text;--> statement-breakpoint
CREATE INDEX "host_sandbox_user" ON "host_sandbox" ("user_id");--> statement-breakpoint
CREATE INDEX "host_sandbox_device" ON "host_sandbox" ("device_id");--> statement-breakpoint
CREATE INDEX "host_sandbox_organization" ON "host_sandbox" ("organization_id");--> statement-breakpoint
CREATE INDEX "host_sandbox_tags" ON "host_sandbox" USING gin ("tags");--> statement-breakpoint
ALTER TABLE "host_sandbox" ADD CONSTRAINT "host_sandbox_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_sandbox" ADD CONSTRAINT "host_sandbox_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_sandbox" ADD CONSTRAINT "host_sandbox_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE SET NULL;