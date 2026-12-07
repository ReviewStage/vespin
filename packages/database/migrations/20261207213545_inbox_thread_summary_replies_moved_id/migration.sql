CREATE OR REPLACE FUNCTION "inbox_thread_summary_replies"() RETURNS trigger LANGUAGE plpgsql AS $replies$
DECLARE
	touched record;
BEGIN
	IF TG_OP = 'INSERT' THEN
		FOR touched IN
			SELECT DISTINCT "agent_id", "thread_root" FROM "replies_after"
			WHERE "thread_root" IS NOT NULL ORDER BY "agent_id", "thread_root"
		LOOP
			PERFORM "inbox_thread_summary_keep"(touched."agent_id", touched."thread_root");
		END LOOP;
	ELSIF TG_OP = 'DELETE' THEN
		FOR touched IN
			SELECT DISTINCT "agent_id", "thread_root" FROM "replies_before"
			WHERE "thread_root" IS NOT NULL ORDER BY "agent_id", "thread_root"
		LOOP
			PERFORM "inbox_thread_summary_keep"(touched."agent_id", touched."thread_root");
		END LOOP;
	ELSE
		FOR touched IN
			WITH "changed" AS (
				SELECT "before"."agent_id" AS "before_agent_id", "before"."thread_root" AS "before_root",
					"after"."agent_id" AS "after_agent_id", "after"."thread_root" AS "after_root"
				FROM "replies_before" "before" FULL JOIN "replies_after" "after" ON "after"."id" = "before"."id"
				WHERE "before"."id" IS NULL OR "after"."id" IS NULL OR ("before"."agent_id", "before"."thread_root", "before"."chat_id", "before"."seq", "before"."item_id", "before"."answers", "before"."client_key", "before"."author", "before"."user_id", "before"."author_name", "before"."created_at") IS DISTINCT FROM ("after"."agent_id", "after"."thread_root", "after"."chat_id", "after"."seq", "after"."item_id", "after"."answers", "after"."client_key", "after"."author", "after"."user_id", "after"."author_name", "after"."created_at")
			)
			SELECT DISTINCT "agent_id", "thread_root" FROM (
				SELECT "before_agent_id" AS "agent_id", "before_root" AS "thread_root" FROM "changed"
				UNION SELECT "after_agent_id", "after_root" FROM "changed"
			) "roots"
			WHERE "thread_root" IS NOT NULL ORDER BY "agent_id", "thread_root"
		LOOP
			PERFORM "inbox_thread_summary_keep"(touched."agent_id", touched."thread_root");
		END LOOP;
	END IF;
	RETURN NULL;
END
$replies$;
