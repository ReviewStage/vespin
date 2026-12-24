-- vespin:online task
ALTER TABLE "task" ADD CONSTRAINT "task_size" CHECK ("size" > 0) NOT VALID;
