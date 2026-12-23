ALTER TABLE "task" ADD "size" integer, ADD "rank" double precision DEFAULT (1 + random());
