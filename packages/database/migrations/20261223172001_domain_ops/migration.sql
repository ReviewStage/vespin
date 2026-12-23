SET LOCAL statement_timeout = '150s';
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
			LOCK TABLE "public"."sync_log", "public"."write_receipt", "public"."usage_charge", "public"."hosted_usage", "public"."admin_favorite", "public"."preview_fork_scrub", "public"."production_database" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."sync_log" SET SCHEMA "ops";
--> statement-breakpoint
CREATE VIEW "public"."sync_log" AS SELECT * FROM "ops"."sync_log";
--> statement-breakpoint
ALTER TABLE "public"."write_receipt" SET SCHEMA "ops";
--> statement-breakpoint
CREATE VIEW "public"."write_receipt" AS SELECT * FROM "ops"."write_receipt";
--> statement-breakpoint
ALTER TABLE "public"."usage_charge" SET SCHEMA "ops";
--> statement-breakpoint
CREATE VIEW "public"."usage_charge" AS SELECT * FROM "ops"."usage_charge";
--> statement-breakpoint
ALTER TABLE "public"."hosted_usage" SET SCHEMA "ops";
--> statement-breakpoint
ALTER TABLE "ops"."hosted_usage" RENAME CONSTRAINT "hosted_usage_user_id_user_id_fk" TO "hosted_usage_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "ops"."hosted_usage" RENAME CONSTRAINT "hosted_usage_user_id_day_pk" TO "hosted_usage_pkey";
--> statement-breakpoint
CREATE VIEW "public"."hosted_usage" AS SELECT * FROM "ops"."hosted_usage";
--> statement-breakpoint
ALTER TABLE "public"."admin_favorite" SET SCHEMA "ops";
--> statement-breakpoint
ALTER TABLE "ops"."admin_favorite" RENAME CONSTRAINT "admin_favorite_admin_id_user_id_fk" TO "admin_favorite_admin_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "ops"."admin_favorite" RENAME CONSTRAINT "admin_favorite_user_id_user_id_fk" TO "admin_favorite_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "ops"."admin_favorite" RENAME CONSTRAINT "admin_favorite_admin_id_user_id_pk" TO "admin_favorite_pkey";
--> statement-breakpoint
CREATE VIEW "public"."admin_favorite" AS SELECT * FROM "ops"."admin_favorite";
--> statement-breakpoint
ALTER TABLE "public"."preview_fork_scrub" SET SCHEMA "ops";
--> statement-breakpoint
CREATE VIEW "public"."preview_fork_scrub" AS SELECT * FROM "ops"."preview_fork_scrub";
--> statement-breakpoint
ALTER TABLE "public"."production_database" SET SCHEMA "ops";
--> statement-breakpoint
CREATE VIEW "public"."production_database" AS SELECT * FROM "ops"."production_database";
