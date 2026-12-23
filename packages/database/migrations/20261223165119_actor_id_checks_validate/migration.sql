ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_target_agent";
--> statement-breakpoint
ALTER TABLE "description_revision" VALIDATE CONSTRAINT "description_revision_agent";
--> statement-breakpoint
ALTER TABLE "description_revision" VALIDATE CONSTRAINT "description_revision_user";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_agent";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_automation";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_user";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_creator_agent";
