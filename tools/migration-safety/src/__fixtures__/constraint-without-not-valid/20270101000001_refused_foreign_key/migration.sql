ALTER TABLE "task" ADD CONSTRAINT "task_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE CASCADE;
