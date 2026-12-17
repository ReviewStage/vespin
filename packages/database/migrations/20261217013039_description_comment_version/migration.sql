CREATE TABLE "description_comment_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"comment_id" uuid NOT NULL,
	"words" text NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	"replaced_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "description_comment_version_comment" ON "description_comment_version" ("comment_id","replaced_at");--> statement-breakpoint
ALTER TABLE "description_comment_version" ADD CONSTRAINT "description_comment_version_pB9r08tkajpS_fkey" FOREIGN KEY ("comment_id") REFERENCES "description_comment"("id") ON DELETE CASCADE;