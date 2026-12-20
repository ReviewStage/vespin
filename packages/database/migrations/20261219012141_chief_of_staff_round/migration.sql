CREATE TABLE "chief_of_staff_round" (
	"agent_id" uuid PRIMARY KEY,
	"user_id" text NOT NULL,
	"mode" text DEFAULT 'dynamic' NOT NULL,
	"next_round_at" timestamp with time zone,
	"last_round_at" timestamp with time zone,
	"quiet_streak" integer DEFAULT 0 NOT NULL,
	"rounds_today" integer DEFAULT 0 NOT NULL,
	"rounds_day" text,
	"seen_change_at" timestamp with time zone,
	"paused_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "chief_of_staff_round_next" ON "chief_of_staff_round" ("next_round_at");--> statement-breakpoint
CREATE INDEX "chief_of_staff_round_user" ON "chief_of_staff_round" ("user_id");--> statement-breakpoint
ALTER TABLE "chief_of_staff_round" ADD CONSTRAINT "chief_of_staff_round_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "chief_of_staff_round" ADD CONSTRAINT "chief_of_staff_round_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;