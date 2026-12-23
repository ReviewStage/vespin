SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
SET LOCAL TimeZone = 'UTC';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "user", "organization" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "usage_charge", "hosted_usage", "write_receipt", "sync_log" IN ACCESS EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
ALTER TABLE "hosted_usage" ALTER COLUMN "day" SET DATA TYPE date USING "day"::date;
--> statement-breakpoint
ALTER TABLE "sync_log" RENAME COLUMN "at" TO "created_at";
--> statement-breakpoint
CREATE TEMPORARY TABLE "partition_swap" ON COMMIT DROP AS
SELECT "held"."table", "held"."upper", "held"."table" || '_' || to_char("held"."upper" - "held"."period", 'YYYYMMDD') AS "first"
FROM (
	SELECT conrelid::regclass::text AS "table",
		(regexp_match(pg_get_constraintdef(oid), '''([^'']+)'''))[1]::timestamptz AS "upper",
		CASE conrelid WHEN 'usage_charge'::regclass THEN interval '1 month' ELSE interval '1 day' END AS "period"
	FROM pg_constraint
	WHERE conname IN ('sync_log_partition_bound', 'usage_charge_partition_bound', 'write_receipt_partition_bound')
	UNION ALL
	SELECT 'hosted_usage', date_trunc('month', now() + interval '7 days') + interval '1 month', interval '1 month'
) AS "held";
--> statement-breakpoint
ALTER TABLE "sync_log" DROP CONSTRAINT "sync_log_pkey";
--> statement-breakpoint
ALTER TABLE "usage_charge" DROP CONSTRAINT "usage_charge_pkey";
--> statement-breakpoint
ALTER TABLE "write_receipt" DROP CONSTRAINT "write_receipt_pkey";
--> statement-breakpoint
DROP INDEX "usage_charge_source";
--> statement-breakpoint
DO $$
DECLARE
	swap record;
	index_name text;
BEGIN
	FOR swap IN SELECT * FROM "partition_swap" LOOP
		IF to_regclass(swap."table" || '_partition_key') IS NOT NULL THEN
			EXECUTE format('ALTER TABLE %I ADD PRIMARY KEY USING INDEX %I', swap."table", swap."table" || '_partition_key');
		END IF;
		FOR index_name IN SELECT indexrelid::regclass::text FROM pg_index WHERE indrelid = swap."table"::regclass LOOP
			EXECUTE format('ALTER INDEX %I RENAME TO %I', index_name, replace(index_name, swap."table", swap."first"));
		END LOOP;
		EXECUTE format('ALTER TABLE %I RENAME TO %I', swap."table", swap."first");
	END LOOP;
END $$;
--> statement-breakpoint
CREATE TABLE "sync_log" (
	"id" bigint DEFAULT nextval('sync_log_id_seq') NOT NULL,
	"txid" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"table_name" text NOT NULL,
	"key" jsonb NOT NULL,
	"topics" jsonb NOT NULL,
	CONSTRAINT "sync_log_pkey" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
ALTER SEQUENCE "sync_log_id_seq" OWNED BY "sync_log"."id";
--> statement-breakpoint
CREATE INDEX "sync_log_txid" ON "sync_log" ("txid");
--> statement-breakpoint
CREATE TABLE "usage_charge" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text,
	"kind" text NOT NULL,
	"source_id" text NOT NULL,
	"figures" jsonb NOT NULL,
	"amount_micro_usd" bigint NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_charge_pkey" PRIMARY KEY("id","occurred_at"),
	CONSTRAINT "usage_charge_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
	CONSTRAINT "usage_charge_kind" CHECK ("kind" in ('sandbox_session')),
	CONSTRAINT "usage_charge_amount" CHECK ("amount_micro_usd" >= 0)
) PARTITION BY RANGE ("occurred_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "usage_charge_source" ON "usage_charge" ("kind","source_id","occurred_at");
--> statement-breakpoint
CREATE INDEX "usage_charge_organization_month" ON "usage_charge" ("organization_id","occurred_at","user_id");
--> statement-breakpoint
CREATE INDEX "usage_charge_unsent_sandbox" ON "usage_charge" (("figures" ->> 'sandboxName')) WHERE "sent_at" is null;
--> statement-breakpoint
CREATE TABLE "hosted_usage" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"dictation_seconds" double precision DEFAULT 0 NOT NULL,
	"voice_seconds" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "hosted_usage_user_id_day_pk" PRIMARY KEY("user_id","day"),
	CONSTRAINT "hosted_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE
) PARTITION BY RANGE ("day");
--> statement-breakpoint
CREATE TABLE "write_receipt" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	CONSTRAINT "write_receipt_pkey" PRIMARY KEY("user_id","key","written_at"),
	CONSTRAINT "write_receipt_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE
) PARTITION BY RANGE ("written_at");
--> statement-breakpoint
DO $$
DECLARE
	swap record;
BEGIN
	FOR swap IN SELECT * FROM "partition_swap" LOOP
		EXECUTE format('ALTER TABLE %I ATTACH PARTITION %I FOR VALUES FROM (MINVALUE) TO (%L)', swap."table", swap."first", swap."upper");
		EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', swap."first", swap."table" || '_partition_bound');
	END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION "write_receipt_claim"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	PERFORM pg_advisory_xact_lock(hashtextextended(NEW."key", hashtextextended(NEW."user_id", 0)));
	IF EXISTS (SELECT 1 FROM "write_receipt" WHERE "user_id" = NEW."user_id" AND "key" = NEW."key") THEN
		RETURN NULL;
	END IF;
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "write_receipt_claim" BEFORE INSERT ON "write_receipt" FOR EACH ROW EXECUTE FUNCTION "write_receipt_claim"();
