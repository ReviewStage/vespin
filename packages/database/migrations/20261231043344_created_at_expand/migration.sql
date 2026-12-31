-- The release before this one still reads and writes "at" until this deploy is promoted, so both
-- columns stand and a trigger keeps them equal. "sync_log" needs no trigger: no insert names either
-- column, and both default to the transaction's now(). It is altered last, the order writers lock in.
ALTER TABLE "description_revision" ADD COLUMN "created_at" timestamp with time zone, ADD CONSTRAINT "description_revision_created_at_set" CHECK ("created_at" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "task_page_version" ADD COLUMN "created_at" timestamp with time zone, ADD CONSTRAINT "task_page_version_created_at_set" CHECK ("created_at" IS NOT NULL) NOT VALID;--> statement-breakpoint
CREATE FUNCTION "created_at_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		NEW."created_at" := coalesce(NEW."created_at", NEW."at");
		NEW."at" := NEW."created_at";
	ELSIF NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
		NEW."at" := NEW."created_at";
	ELSE
		NEW."created_at" := NEW."at";
	END IF;
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "created_at_mirror" BEFORE INSERT OR UPDATE ON "description_revision" FOR EACH ROW EXECUTE FUNCTION "created_at_mirror"();--> statement-breakpoint
CREATE TRIGGER "created_at_mirror" BEFORE INSERT OR UPDATE ON "task_page_version" FOR EACH ROW EXECUTE FUNCTION "created_at_mirror"();--> statement-breakpoint
ALTER TABLE "sync_log" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sync_log" ALTER COLUMN "created_at" SET DEFAULT now(), ADD CONSTRAINT "sync_log_created_at_set" CHECK ("created_at" IS NOT NULL) NOT VALID;
