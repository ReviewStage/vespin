CREATE TABLE "session_claim" (
	"session_id" text PRIMARY KEY,
	"holder" uuid NOT NULL,
	"held_until" timestamp with time zone NOT NULL
);
