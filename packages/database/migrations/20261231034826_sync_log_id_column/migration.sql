CREATE SEQUENCE "sync_log_id_seq" AS bigint;--> statement-breakpoint
ALTER TABLE "sync_log" ADD COLUMN "id" bigint;--> statement-breakpoint
ALTER SEQUENCE "sync_log_id_seq" OWNED BY "sync_log"."id";--> statement-breakpoint
ALTER TABLE "sync_log" ALTER COLUMN "id" SET DEFAULT nextval('sync_log_id_seq');--> statement-breakpoint
ALTER TABLE "sync_log" ADD CONSTRAINT "sync_log_id_not_null" NOT NULL "id" NOT VALID;
