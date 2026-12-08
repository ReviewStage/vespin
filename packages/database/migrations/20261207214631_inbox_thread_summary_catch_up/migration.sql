SELECT "inbox_thread_summary_keep"("due"."agent_id", "due"."thread_root") FROM (
	SELECT DISTINCT "reply"."agent_id", "reply"."thread_root" FROM "inbox_message" "reply"
	JOIN "inbox_message" "root" ON "root"."agent_id" = "reply"."agent_id" AND "root"."chat_id" = "reply"."thread_root"
	WHERE "reply"."thread_root" IS NOT NULL AND "root"."thread_summary" IS NULL
	ORDER BY "reply"."agent_id", "reply"."thread_root"
) "due";
