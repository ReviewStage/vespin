ALTER TABLE "device_agent_line" ADD CONSTRAINT "device_agent_line_settled_claimed" CHECK ("settled_at" is null or "claimed_at" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "device_agent_line" ADD CONSTRAINT "device_agent_line_token_claimed" CHECK ("claim_token" is null or "claimed_at" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "device_agent_line" ADD CONSTRAINT "device_agent_line_exit_settled" CHECK ("exit_code" is null or "settled_at" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "device_agent_request" ADD CONSTRAINT "device_agent_request_settled_claimed" CHECK ("settled_at" is null or "claimed_at" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "sandbox_request" ADD CONSTRAINT "sandbox_request_answered_claimed" CHECK ("answered_at" is null or "claimed_at" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "later_item" ADD CONSTRAINT "later_item_notified_reminds" CHECK ("notified_at" is null or "remind_at" is not null) NOT VALID;
