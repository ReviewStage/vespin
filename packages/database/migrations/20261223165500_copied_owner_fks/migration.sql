-- vespin:online agent attachment conversations inbox_item task task_page_version turns
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "agent_id_organization_id" ON "agent" ("id","organization_id");
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agent_id_organization_id' AND conrelid = '"agent"'::regclass) THEN
		ALTER TABLE "agent" ADD CONSTRAINT "agent_id_organization_id" UNIQUE USING INDEX "agent_id_organization_id";
	END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "conversations_id_user_id" ON "conversations" ("id","user_id");
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'conversations_id_user_id' AND conrelid = '"conversations"'::regclass) THEN
		ALTER TABLE "conversations" ADD CONSTRAINT "conversations_id_user_id" UNIQUE USING INDEX "conversations_id_user_id";
	END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "task_id_organization_id" ON "task" ("id","organization_id");
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_id_organization_id' AND conrelid = '"task"'::regclass) THEN
		ALTER TABLE "task" ADD CONSTRAINT "task_id_organization_id" UNIQUE USING INDEX "task_id_organization_id";
	END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agent_task_organization_fk' AND conrelid = '"agent"'::regclass) THEN
		ALTER TABLE "agent" ADD CONSTRAINT "agent_task_organization_fk" FOREIGN KEY ("task_id","organization_id") REFERENCES "task"("id","organization_id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "agent" VALIDATE CONSTRAINT "agent_task_organization_fk";
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inbox_item_agent_organization_fk' AND conrelid = '"inbox_item"'::regclass) THEN
		ALTER TABLE "inbox_item" ADD CONSTRAINT "inbox_item_agent_organization_fk" FOREIGN KEY ("agent_id","organization_id") REFERENCES "agent"("id","organization_id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "inbox_item" VALIDATE CONSTRAINT "inbox_item_agent_organization_fk";
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attachment_task_organization_fk' AND conrelid = '"attachment"'::regclass) THEN
		ALTER TABLE "attachment" ADD CONSTRAINT "attachment_task_organization_fk" FOREIGN KEY ("task_id","organization_id") REFERENCES "task"("id","organization_id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "attachment" VALIDATE CONSTRAINT "attachment_task_organization_fk";
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_page_version_task_organization_fk' AND conrelid = '"task_page_version"'::regclass) THEN
		ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_task_organization_fk" FOREIGN KEY ("task_id","workspace_id") REFERENCES "task"("id","organization_id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "task_page_version_task_organization_fk";
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'turns_conversation_owner_fk' AND conrelid = '"turns"'::regclass) THEN
		ALTER TABLE "turns" ADD CONSTRAINT "turns_conversation_owner_fk" FOREIGN KEY ("conversation_id","user_id") REFERENCES "conversations"("id","user_id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_conversation_owner_fk";
