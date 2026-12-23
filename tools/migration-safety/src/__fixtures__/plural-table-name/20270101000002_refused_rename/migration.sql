CREATE TABLE "note" ("created_at" timestamp with time zone DEFAULT now() NOT NULL);
ALTER TABLE "note" RENAME TO "notes";
