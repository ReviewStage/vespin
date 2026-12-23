-- vespin:online messages
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_role_known";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_known";
