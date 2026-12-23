CREATE TABLE "note" ("created_at" timestamp with time zone DEFAULT now() NOT NULL, "status" text, CONSTRAINT "c" CHECK ("status" IN ('open', 'cancelled')));
