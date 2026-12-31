ALTER TABLE "conversation_usage_shares"
	ALTER COLUMN "input_tokens" SET DATA TYPE bigint USING "input_tokens"::bigint,
	ALTER COLUMN "output_tokens" SET DATA TYPE bigint USING "output_tokens"::bigint,
	ALTER COLUMN "cached_input_tokens" SET DATA TYPE bigint USING "cached_input_tokens"::bigint,
	ALTER COLUMN "cache_write_tokens" SET DATA TYPE bigint USING "cache_write_tokens"::bigint;
