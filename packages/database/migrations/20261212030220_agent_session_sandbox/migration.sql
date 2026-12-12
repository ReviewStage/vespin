CREATE TABLE "agent_session_sandbox" (
	"session_id" text PRIMARY KEY,
	"agent_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"instance_id" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "agent_session_sandbox_agent" ON "agent_session_sandbox" ("agent_id");--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD CONSTRAINT "agent_session_sandbox_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
INSERT INTO "agent_session_sandbox" ("session_id", "agent_id", "provider", "instance_id", "recorded_at")
SELECT DISTINCT ON ("session_id")
	"session_id",
	"agent_id",
	'vercel',
	'agent-sandbox-' || left(encode(sha256(convert_to("session_id", 'UTF8')), 'hex'), 32),
	now()
FROM "agent_runner_record"
ORDER BY "session_id"
ON CONFLICT ("session_id") DO NOTHING;
