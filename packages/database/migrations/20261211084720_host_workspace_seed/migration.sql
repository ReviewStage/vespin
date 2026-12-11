CREATE TABLE "host_workspace_seed_failure" (
	"organization_id" text,
	"device_id" uuid,
	"user_id" text NOT NULL,
	"repository" text,
	"failure" text NOT NULL,
	"failed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "host_workspace_seed_failure_pkey" PRIMARY KEY("organization_id","device_id","repository")
);
--> statement-breakpoint
CREATE TABLE "host_workspace_seed" (
	"organization_id" text,
	"device_id" uuid,
	"user_id" text NOT NULL,
	"generation" integer NOT NULL,
	"base" text NOT NULL,
	"repositories" text[] NOT NULL,
	"size_bytes" bigint NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	CONSTRAINT "host_workspace_seed_pkey" PRIMARY KEY("organization_id","device_id")
);
--> statement-breakpoint
CREATE INDEX "host_workspace_seed_user" ON "host_workspace_seed" ("user_id");--> statement-breakpoint
CREATE INDEX "host_workspace_seed_device" ON "host_workspace_seed" ("device_id");--> statement-breakpoint
ALTER TABLE "host_workspace_seed_failure" ADD CONSTRAINT "host_workspace_seed_failure_ho3o5cJwkmml_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_workspace_seed_failure" ADD CONSTRAINT "host_workspace_seed_failure_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_workspace_seed_failure" ADD CONSTRAINT "host_workspace_seed_failure_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_workspace_seed" ADD CONSTRAINT "host_workspace_seed_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_workspace_seed" ADD CONSTRAINT "host_workspace_seed_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_workspace_seed" ADD CONSTRAINT "host_workspace_seed_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;