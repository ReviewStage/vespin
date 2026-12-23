-- vespin:migration-safety allow plural-table-name the auth library reads this name
CREATE TABLE "passkeys" ("created_at" timestamp with time zone DEFAULT now() NOT NULL);
