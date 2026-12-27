CREATE TABLE "sandbox_pool" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"provider" text NOT NULL,
	"namespace" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"sandbox_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
