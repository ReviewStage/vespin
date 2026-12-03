CREATE TABLE "agent_repository_copy" (
	"agent_id" uuid PRIMARY KEY,
	"sandbox_session_id" text NOT NULL,
	"total" integer NOT NULL,
	"landed" integer NOT NULL,
	"failed" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sandbox_firewall_clone" (
	"sandbox_session_id" text,
	"user_id" text,
	"agent_id" uuid NOT NULL,
	"sealed_entries" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sandbox_firewall_clone_pkey" PRIMARY KEY("user_id","sandbox_session_id")
);
--> statement-breakpoint
CREATE INDEX "sandbox_firewall_clone_agent" ON "sandbox_firewall_clone" ("agent_id");--> statement-breakpoint
ALTER TABLE "agent_repository_copy" ADD CONSTRAINT "agent_repository_copy_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sandbox_firewall_clone" ADD CONSTRAINT "sandbox_firewall_clone_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sandbox_firewall_clone" ADD CONSTRAINT "sandbox_firewall_clone_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;