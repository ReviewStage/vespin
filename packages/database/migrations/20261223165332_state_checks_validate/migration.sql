ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_ended_settled";--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_running_started";--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_cancel_key_requested";--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_canceler_requested";--> statement-breakpoint
ALTER TABLE "device" VALIDATE CONSTRAINT "device_default_standing";--> statement-breakpoint
ALTER TABLE "agent_sandbox" VALIDATE CONSTRAINT "agent_sandbox_released_booted";--> statement-breakpoint
ALTER TABLE "device_agent_line" VALIDATE CONSTRAINT "device_agent_line_settled_claimed";--> statement-breakpoint
ALTER TABLE "device_agent_line" VALIDATE CONSTRAINT "device_agent_line_token_claimed";--> statement-breakpoint
ALTER TABLE "device_agent_line" VALIDATE CONSTRAINT "device_agent_line_exit_settled";--> statement-breakpoint
ALTER TABLE "device_agent_request" VALIDATE CONSTRAINT "device_agent_request_settled_claimed";--> statement-breakpoint
ALTER TABLE "sandbox_request" VALIDATE CONSTRAINT "sandbox_request_answered_claimed";--> statement-breakpoint
ALTER TABLE "later_item" VALIDATE CONSTRAINT "later_item_notified_reminds";
