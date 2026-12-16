CREATE TABLE "agent_desktop_driver" (
	"conversation_id" uuid PRIMARY KEY,
	"driver_user_id" text NOT NULL,
	"held_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_desktop_driver" ADD CONSTRAINT "agent_desktop_driver_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_desktop_driver" ADD CONSTRAINT "agent_desktop_driver_driver_user_id_user_id_fkey" FOREIGN KEY ("driver_user_id") REFERENCES "user"("id") ON DELETE CASCADE;