CREATE TABLE "base_snapshot" (
	"provider" text,
	"provision_hash" text,
	"vcpus" integer,
	"state" text NOT NULL,
	"snapshot_id" text,
	"build_started_at" timestamp with time zone NOT NULL,
	"ready_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "base_snapshot_pkey" PRIMARY KEY("provider","provision_hash","vcpus")
);
--> statement-breakpoint
CREATE INDEX "base_snapshot_provider_ready" ON "base_snapshot" ("provider","state","ready_at");