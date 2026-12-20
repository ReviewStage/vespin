CREATE TABLE "agent_viewer" (
	"agent_id" uuid,
	"user_id" text,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_viewer_pkey" PRIMARY KEY("agent_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "agent_viewer" ADD CONSTRAINT "agent_viewer_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_viewer" ADD CONSTRAINT "agent_viewer_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;