CREATE OR REPLACE FUNCTION "inbox_thread_summary"("root_agent_id" uuid, "root_id" text) RETURNS jsonb LANGUAGE sql STABLE AS $summary$
	WITH "reply" AS (
		SELECT
			"m"."chat_id" AS "id",
			"m"."seq",
			"m"."created_at",
			CASE "m"."author" WHEN 'member' THEN 'person' ELSE 'agent' END AS "kind",
			"m"."user_id",
			CASE
				WHEN "m"."author" <> 'member' THEN "m"."author_name"
				WHEN "m"."user_id" IS NULL THEN coalesce("m"."slack_author" ->> 'name', (
					SELECT "l"."metadata" ->> 'by' FROM "messages" "l"
					WHERE "l"."id" = "m"."line_id" AND "l"."metadata" ->> 'channel' = 'slack'
				))
			END AS "name",
			NOT ("m"."item_id" IS NOT NULL AND ("m"."answers" IS NOT NULL OR EXISTS (
				SELECT 1 FROM "inbox_item" "i" WHERE "i"."id" = "m"."item_id" AND "i"."answer_key" = "m"."client_key"
			))) AS "said",
			EXISTS (
				SELECT 1 FROM "inbox_item" "i" WHERE "i"."agent_id" = "m"."agent_id" AND "i"."key" = "m"."chat_id"
			) AS "asked"
		FROM "inbox_message" "m"
		WHERE "m"."agent_id" = "root_agent_id" AND "m"."thread_root" = "root_id"
	),
	"replier" AS (
		SELECT
			"kind",
			"user_id",
			(array_agg("name" ORDER BY "seq" DESC))[1] AS "name",
			min("seq") AS "first",
			floor(extract(epoch FROM min("created_at")) * 1000)::float8 AS "first_at"
		FROM "reply"
		WHERE "said"
		GROUP BY "kind", "user_id", CASE WHEN "kind" = 'person' THEN "name" END
	)
	SELECT CASE WHEN EXISTS (SELECT 1 FROM "reply") THEN jsonb_build_object(
		'count', (SELECT count(*) FROM "reply" WHERE "said"),
		'lastAt', (SELECT max("created_at") FROM "reply" WHERE "said"),
		'repliers', coalesce((
			SELECT jsonb_agg(jsonb_build_object('kind', "kind", 'userId', "user_id", 'name', "name", 'firstAt', "first_at") ORDER BY "first")
			FROM "replier"
		), '[]'::jsonb),
		'asked', coalesce((SELECT jsonb_agg("id" ORDER BY "seq") FROM "reply" WHERE "asked"), '[]'::jsonb)
	) END
$summary$;
