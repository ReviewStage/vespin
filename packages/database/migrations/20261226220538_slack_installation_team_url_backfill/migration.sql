-- backfill: an install made before team_url takes its workspace's address from the Slack permalinks its agents' messages already keep, reading only those to a channel one of the install's own threads is in, since messages outlive a switch to another Slack workspace and threads do not. An install with no such permalink, or with more than one address, is left null until Slack is connected again, and a filled one is not read, so a second run writes nothing.
WITH "threaded" AS (
	SELECT DISTINCT "slack_agent_thread"."organization_id", "slack_agent_thread"."agent_id", "slack_agent_thread"."channel_id"
	FROM "slack_agent_thread"
	JOIN "slack_installation" ON "slack_installation"."organization_id" = "slack_agent_thread"."organization_id"
	WHERE "slack_installation"."team_url" IS NULL
),
"addressed" AS (
	SELECT "threaded"."organization_id", min("kept"."url") AS "url"
	FROM "threaded"
	JOIN "agent" ON "agent"."id" = "threaded"."agent_id"
	JOIN "messages" ON "messages"."conversation_id" = "agent"."conversation_id"
	CROSS JOIN LATERAL (
		SELECT substring("messages"."metadata" ->> 'url' FROM '^(https://[a-z0-9-]+(?:\.enterprise)?\.slack\.com/)archives/' || "threaded"."channel_id" || '/') AS "url"
	) AS "kept"
	WHERE "messages"."metadata" ->> 'channel' = 'slack' AND "kept"."url" IS NOT NULL
	GROUP BY "threaded"."organization_id"
	HAVING count(DISTINCT "kept"."url") = 1
)
UPDATE "slack_installation"
SET "team_url" = "addressed"."url"
FROM "addressed"
WHERE "slack_installation"."organization_id" = "addressed"."organization_id"
	AND "slack_installation"."team_url" IS NULL;
