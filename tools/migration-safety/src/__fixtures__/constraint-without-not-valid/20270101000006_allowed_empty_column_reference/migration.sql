ALTER TABLE "task" ADD COLUMN "owner_id" text REFERENCES "user"("id");
