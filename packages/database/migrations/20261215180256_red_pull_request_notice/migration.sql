CREATE TABLE "red_pull_request_notice" (
	"organization_id" text,
	"repository" text,
	"number" integer,
	"day" text,
	"manager_agent_id" uuid,
	"noticed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "red_pull_request_notice_pkey" PRIMARY KEY("organization_id","repository","number","day")
);
--> statement-breakpoint
CREATE INDEX "red_pull_request_notice_day" ON "red_pull_request_notice" ("day");--> statement-breakpoint
ALTER TABLE "red_pull_request_notice" ADD CONSTRAINT "red_pull_request_notice_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "red_pull_request_notice" ADD CONSTRAINT "red_pull_request_notice_manager_agent_id_agent_id_fkey" FOREIGN KEY ("manager_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;