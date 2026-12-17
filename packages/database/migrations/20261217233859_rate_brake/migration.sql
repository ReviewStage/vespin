CREATE TABLE "rate_brake" (
	"bucket" text,
	"subject" text,
	"window_start" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "rate_brake_pkey" PRIMARY KEY("bucket","subject")
);
--> statement-breakpoint
CREATE INDEX "rate_brake_expires_at_idx" ON "rate_brake" ("expires_at");