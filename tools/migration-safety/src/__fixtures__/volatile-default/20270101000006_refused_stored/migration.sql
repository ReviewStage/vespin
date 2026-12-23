ALTER TABLE "task" ADD COLUMN "wide" integer GENERATED ALWAYS AS ("size" * 2) STORED;
