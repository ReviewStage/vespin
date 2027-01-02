CREATE TABLE "agent_working_board" (
	"agent_id" uuid PRIMARY KEY,
	"body" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_working_board" ADD CONSTRAINT "agent_working_board_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;