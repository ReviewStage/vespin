ALTER TABLE "task" ADD CONSTRAINT "task_size" CHECK (("size" > 0) OR ("size" IS NULL)) NOT VALID, ADD CONSTRAINT "task_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "user"("id") NOT VALID;
