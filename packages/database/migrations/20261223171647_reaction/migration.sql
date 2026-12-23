CREATE TABLE "reaction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"message_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" text,
	"actor_agent_id" uuid,
	"kind" text NOT NULL,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reaction_actor" CHECK (("actor_kind" = 'member' and "actor_user_id" is not null and "actor_agent_id" is null) or ("actor_kind" = 'agent' and "actor_agent_id" is not null and "actor_user_id" is null)),
	CONSTRAINT "reaction_kind" CHECK ("kind" <> '' and "emoji" <> '')
);
--> statement-breakpoint
CREATE INDEX "reaction_message" ON "reaction" ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reaction_message_user" ON "reaction" ("message_id","kind","actor_user_id") WHERE "actor_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "reaction_message_agent" ON "reaction" ("message_id","kind","actor_agent_id") WHERE "actor_agent_id" is not null;--> statement-breakpoint
CREATE INDEX "reaction_actor_user" ON "reaction" ("actor_user_id") WHERE "actor_user_id" is not null;--> statement-breakpoint
CREATE INDEX "reaction_actor_agent" ON "reaction" ("actor_agent_id") WHERE "actor_agent_id" is not null;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_message_id_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_actor_agent_id_agent_id_fkey" FOREIGN KEY ("actor_agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;