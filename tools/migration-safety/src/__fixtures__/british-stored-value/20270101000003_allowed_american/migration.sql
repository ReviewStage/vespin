CREATE TABLE "note" ("created_at" timestamp with time zone DEFAULT now() NOT NULL, "status" text CHECK ("status" IN ('open', 'canceled')));
