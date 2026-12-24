ALTER TABLE "task" ALTER COLUMN "note" TYPE text USING upper("note");
