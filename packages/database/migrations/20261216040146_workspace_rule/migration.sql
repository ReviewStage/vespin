CREATE TABLE "workspace_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"text" text NOT NULL,
	"state" text NOT NULL,
	"added_by_user_id" text,
	"pinned_at" timestamp with time zone,
	"edited_by_user_id" text,
	"edited_at" timestamp with time zone,
	"agent_id" uuid,
	"task_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workspace_rule_state" CHECK ("state" in ('pinned', 'proposed')),
	CONSTRAINT "workspace_rule_pinned_at" CHECK (("state" = 'pinned') = ("pinned_at" is not null))
);
--> statement-breakpoint
CREATE INDEX "workspace_rule_organization_state" ON "workspace_rule" ("organization_id","state","pinned_at");--> statement-breakpoint
CREATE INDEX "workspace_rule_agent" ON "workspace_rule" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX "workspace_rule_task" ON "workspace_rule" ("task_id") WHERE "task_id" is not null;--> statement-breakpoint
ALTER TABLE "workspace_rule" ADD CONSTRAINT "workspace_rule_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "workspace_rule" ADD CONSTRAINT "workspace_rule_added_by_user_id_user_id_fkey" FOREIGN KEY ("added_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "workspace_rule" ADD CONSTRAINT "workspace_rule_edited_by_user_id_user_id_fkey" FOREIGN KEY ("edited_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "workspace_rule" ADD CONSTRAINT "workspace_rule_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "workspace_rule" ADD CONSTRAINT "workspace_rule_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE SET NULL;