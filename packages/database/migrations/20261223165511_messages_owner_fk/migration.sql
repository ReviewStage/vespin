-- vespin:online conversations messages
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_conversation_owner_fk' AND conrelid = '"messages"'::regclass) THEN
		ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_owner_fk" FOREIGN KEY ("conversation_id","user_id") REFERENCES "conversations"("id","user_id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_conversation_owner_fk";
