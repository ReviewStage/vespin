UPDATE "manager_chat_reaction" SET "emoji" = CASE "kind" WHEN 'thumbsup' THEN '👍' WHEN 'thumbsdown' THEN '👎' END WHERE "emoji" IS NULL;--> statement-breakpoint
ALTER TABLE "manager_chat_reaction" ALTER COLUMN "emoji" SET NOT NULL;
