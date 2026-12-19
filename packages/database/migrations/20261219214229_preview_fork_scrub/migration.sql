CREATE TABLE "preview_fork_scrub" (
	"database_host" text PRIMARY KEY,
	"scrubbed_at" timestamp with time zone DEFAULT now() NOT NULL
);
