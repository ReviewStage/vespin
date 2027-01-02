ALTER TABLE "hosted_usage"
	ALTER COLUMN "day" SET DATA TYPE date USING "day"::date,
	ALTER COLUMN "dictation_seconds" SET DATA TYPE bigint USING "dictation_seconds"::bigint,
	ALTER COLUMN "voice_seconds" SET DATA TYPE bigint USING "voice_seconds"::bigint;
