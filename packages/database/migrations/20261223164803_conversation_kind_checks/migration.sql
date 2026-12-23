DROP INDEX "conversations_standing_main";--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_kind" CHECK ("kind" in ('child', 'agent')) NOT VALID;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_child_parent" CHECK (("kind" = 'child') = ("parent_conversation_id" is not null)) NOT VALID;
