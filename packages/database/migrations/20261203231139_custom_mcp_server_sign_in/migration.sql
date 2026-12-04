ALTER TABLE "custom_mcp_server" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "custom_mcp_server" ADD COLUMN "state_issued_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "custom_mcp_server_state_idx" ON "custom_mcp_server" ("state");