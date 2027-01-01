-- Takes row locks alone, so usage is read throughout. "attributed_turns" 0 has the release before this one rebuild a row
-- from its turns, which leaves "shares" null for this release to rebuild in turn, so neither adds to totals that miss
-- the other's turns.
-- The rows are locked by one statement and filled by the next, whose snapshot then holds every share their last writer
-- committed. A row a turn is ending on is passed over: its "shares" stay null, which reads and rebuilds from the turns.
-- A second run finds no row to write.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
DO $$
DECLARE
	held uuid[];
BEGIN
	held := ARRAY(
		SELECT "conversation_id" FROM "conversation_usage"
		WHERE "shares" IS NULL AND "attributed_turns" = "turns"
		FOR UPDATE SKIP LOCKED
	);
	UPDATE "conversation_usage" SET "shares" = "summed"."shares", "attributed_turns" = 0
	FROM (
		SELECT "conversation_id", jsonb_agg(jsonb_build_object(
			'model', "model",
			'payer', "payer",
			'inputTokens', "input_tokens",
			'outputTokens', "output_tokens",
			'cachedInputTokens', "cached_input_tokens",
			'cacheWriteTokens', "cache_write_tokens"
		)) AS "shares"
		FROM "conversation_usage_shares"
		WHERE "conversation_id" = ANY(held)
		GROUP BY "conversation_id"
	) AS "summed"
	WHERE "conversation_usage"."conversation_id" = "summed"."conversation_id";
END
$$;
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
