-- vespin:online messages turns sandbox_owner
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.messages'::regclass AND conname = 'messages_awaits_turn_id_turns_id_fkey') THEN
    ALTER TABLE "messages" ADD CONSTRAINT "messages_awaits_turn_id_turns_id_fkey" FOREIGN KEY ("awaits_turn_id") REFERENCES "turns"("id") ON DELETE SET NULL NOT VALID;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.messages'::regclass AND conname = 'messages_sender_agent_id_agent_id_fkey') THEN
    ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_agent_id_agent_id_fkey" FOREIGN KEY ("sender_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL NOT VALID;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.messages'::regclass AND conname = 'messages_sender_automation_id_automation_id_fkey') THEN
    ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_automation_id_automation_id_fkey" FOREIGN KEY ("sender_automation_id") REFERENCES "automation"("id") ON DELETE SET NULL NOT VALID;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.turns'::regclass AND conname = 'turns_cancel_requested_by_agent_id_fkey') THEN
    ALTER TABLE "turns" ADD CONSTRAINT "turns_cancel_requested_by_agent_id_fkey" FOREIGN KEY ("cancel_requested_by") REFERENCES "agent"("id") ON DELETE SET NULL NOT VALID;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sandbox_owner'::regclass AND conname = 'sandbox_owner_agent_id_agent_id_fkey') THEN
    ALTER TABLE "sandbox_owner" ADD CONSTRAINT "sandbox_owner_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL NOT VALID;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sandbox_owner'::regclass AND conname = 'sandbox_owner_user_id_user_id_fkey') THEN
    ALTER TABLE "sandbox_owner" ADD CONSTRAINT "sandbox_owner_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
