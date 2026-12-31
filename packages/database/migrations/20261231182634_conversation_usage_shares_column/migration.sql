-- "conversation_usage"."shares" replaces "conversation_usage_shares" and "conversation_usage_models". Neither table is
-- declared any longer, nor is "conversation_usage"."attributed_turns", but the release before this one still uses all
-- three while this one migrates, so the next release's migration drops them
-- (apps/web/server/README.md, "Dropping a column").
ALTER TABLE "conversation_usage" ADD COLUMN "shares" jsonb;
--> statement-breakpoint
-- backfill: the ALTER above holds the table's lock, so every writer has committed. "attributed_turns" 0 has the release
-- before this one rebuild a row from its turns, which leaves "shares" null for this release to rebuild in turn, so
-- neither adds to totals that miss the other's turns. A second run finds no row to write.
UPDATE "conversation_usage" SET
	"shares" = (
		SELECT jsonb_agg(jsonb_build_object(
			'model', "share"."model",
			'payer', "share"."payer",
			'inputTokens', "share"."input_tokens",
			'outputTokens', "share"."output_tokens",
			'cachedInputTokens', "share"."cached_input_tokens",
			'cacheWriteTokens', "share"."cache_write_tokens"
		))
		FROM "conversation_usage_shares" AS "share"
		WHERE "share"."conversation_id" = "conversation_usage"."conversation_id"
	),
	"attributed_turns" = 0
WHERE "shares" IS NULL AND "attributed_turns" = "turns";
