CREATE TABLE "production_database" (
	"database_host" text PRIMARY KEY,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "preview_fork_scrub" (
	"database_host" text PRIMARY KEY,
	"scrubbed_at" timestamp with time zone DEFAULT now() NOT NULL
);
