-- no-transaction
DO $backfill$
DECLARE
	roots record;
	after_agent uuid := '00000000-0000-0000-0000-000000000000';
	after_chat text := '';
BEGIN
	LOOP
		SELECT array_agg("due"."agent_id" ORDER BY "due"."agent_id", "due"."chat_id") AS "agents",
			array_agg("due"."chat_id" ORDER BY "due"."agent_id", "due"."chat_id") AS "chats"
		INTO roots FROM (
			SELECT "agent_id", "chat_id" FROM "inbox_message"
			WHERE ("agent_id", "chat_id") > (after_agent, after_chat)
				AND jsonb_path_exists("thread_summary", '$.repliers[*] ? (@.kind == "person" && @.userId != null && @.name != null)')
			ORDER BY "agent_id", "chat_id" LIMIT 100
		) "due";
		EXIT WHEN roots."agents" IS NULL;
		FOR place IN 1..cardinality(roots."agents") LOOP
			PERFORM "inbox_thread_summary_keep"(roots."agents"[place], roots."chats"[place]);
		END LOOP;
		after_agent := roots."agents"[cardinality(roots."agents")];
		after_chat := roots."chats"[cardinality(roots."chats")];
		COMMIT;
	END LOOP;
END
$backfill$;
