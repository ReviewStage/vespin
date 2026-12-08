INSERT INTO "origin" ("organization_id", "kind", "agent_id", "chat_id", "requester_user_id")
SELECT DISTINCT ON ("said"."agent_id", "said"."chat_id") "manager"."organization_id", 'member_message', "said"."agent_id", "said"."chat_id", "said"."user_id"
FROM (
	SELECT "from_message"->>'agentId' AS "agent_id", "from_message"->>'chatId' AS "chat_id" FROM "task" WHERE "from_message" IS NOT NULL
	UNION ALL
	SELECT "from_message"->>'agentId' AS "agent_id", "from_message"->>'chatId' AS "chat_id" FROM "agent" WHERE "from_message" IS NOT NULL
) AS "named"
INNER JOIN "inbox_message" AS "said" ON "said"."agent_id" = CASE WHEN "named"."agent_id" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN "named"."agent_id"::uuid END AND "said"."chat_id" = "named"."chat_id" AND "said"."author" = 'member'
INNER JOIN "agent" AS "manager" ON "manager"."id" = "said"."agent_id"
ORDER BY "said"."agent_id", "said"."chat_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "origin_link" ("origin_id", "subject_kind", "task_id", "how", "position")
SELECT "origin"."id", 'task', "task"."id", CASE WHEN "task"."from_message"->>'how' IN ('named', 'only') THEN "task"."from_message"->>'how' ELSE 'inferred' END, 0
FROM "task"
INNER JOIN "origin" ON "origin"."agent_id" = CASE WHEN "task"."from_message"->>'agentId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN ("task"."from_message"->>'agentId')::uuid END AND "origin"."chat_id" = "task"."from_message"->>'chatId'
WHERE "task"."from_message" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "origin_link" ("origin_id", "subject_kind", "agent_id", "how", "position")
SELECT "origin"."id", 'agent', "agent"."id", CASE WHEN "agent"."from_message"->>'how' IN ('named', 'only') THEN "agent"."from_message"->>'how' ELSE 'inferred' END, 0
FROM "agent"
INNER JOIN "origin" ON "origin"."agent_id" = CASE WHEN "agent"."from_message"->>'agentId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN ("agent"."from_message"->>'agentId')::uuid END AND "origin"."chat_id" = "agent"."from_message"->>'chatId'
WHERE "agent"."from_message" IS NOT NULL
ON CONFLICT DO NOTHING;
