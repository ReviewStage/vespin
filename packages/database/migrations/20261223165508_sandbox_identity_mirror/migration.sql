-- Expand step of merging "agent_sandbox", "host_sandbox" and "sandbox_owner" into "sandbox", and "agent_sandbox_beat"
-- into "sandbox_presence". Reads and writes stay on the old tables; triggers keep the new ones equal to them, so the
-- deployment before this one, which serves until this build is promoted, is mirrored too.
-- "agent_sandbox_terminal" is not carried over: nothing reads it.
-- The locks hold writes to the tables mirrored from before the backfill reads them until the triggers commit.
LOCK TABLE "agent_sandbox_beat", "agent_sandbox", "host_sandbox", "sandbox_owner", "agent_session_sandbox" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
ALTER TABLE "sandbox_presence" SET (fillfactor = 70);
--> statement-breakpoint
-- What "sandbox" should hold, read from the old tables. Every reference is read through its parent, so one whose
-- parent is gone, or is being deleted in this transaction, reads null rather than failing the foreign key.
CREATE VIEW "sandbox_source" AS
SELECT
	"named"."provider_ref",
	CASE WHEN "host"."name" IS NOT NULL THEN 'host' ELSE (
		SELECT "placed"."provider" FROM "agent_session_sandbox" AS "placed"
		WHERE "placed"."instance_id" = "named"."provider_ref" ORDER BY "placed"."recorded_at" DESC LIMIT 1
	) END AS "provider",
	coalesce("host"."kind", CASE WHEN coalesce("used"."agent_id", "owner"."agent_id") IS NULL THEN 'workspace-source' ELSE 'agent' END) AS "kind",
	"organization"."id" AS "organization_id",
	"user"."id" AS "user_id",
	"agent"."id" AS "agent_id",
	"device"."id" AS "device_id",
	"used"."state", "used"."used_at", "used"."booting_since", "used"."release_attempted_at", "used"."delete_pending_since",
	"host"."desired_state", "host"."started_at", "host"."last_used_at", "host"."session", "host"."image_digest", "host"."arch", "host"."tags",
	coalesce("owner"."created_at", "host"."created_at") AS "created_at"
FROM (
	SELECT "sandbox_name" AS "provider_ref" FROM "agent_sandbox"
	UNION SELECT "name" FROM "host_sandbox"
	UNION SELECT "sandbox_name" FROM "sandbox_owner"
) AS "named"
LEFT JOIN "agent_sandbox" AS "used" ON "used"."sandbox_name" = "named"."provider_ref"
LEFT JOIN "host_sandbox" AS "host" ON "host"."name" = "named"."provider_ref"
LEFT JOIN "sandbox_owner" AS "owner" ON "owner"."sandbox_name" = "named"."provider_ref"
LEFT JOIN "agent" ON "agent"."id" = coalesce("used"."agent_id", "owner"."agent_id")
LEFT JOIN "organization" ON "organization"."id" = coalesce("owner"."organization_id", "agent"."organization_id", "host"."organization_id")
LEFT JOIN "user" ON "user"."id" = coalesce("owner"."user_id", "agent"."user_id", "host"."user_id")
LEFT JOIN "device" ON "device"."id" = "host"."device_id";
--> statement-breakpoint
-- The lock comes first, so of two transactions writing one sandbox's old rows the second reads what the first wrote.
-- "provider" and "kind" are kept once known: a session that moves to another sandbox no longer names this one's
-- provider, and an agent's deletion does not turn its sandbox into a workspace's.
CREATE FUNCTION "sandbox_mirror_ref"("ref" text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
	PERFORM pg_advisory_xact_lock(hashtextextended("ref", 0));
	DELETE FROM "sandbox" WHERE "provider_ref" = "ref"
		AND NOT EXISTS (SELECT 1 FROM "sandbox_source" AS "source" WHERE "source"."provider_ref" = "ref");
	INSERT INTO "sandbox" AS "kept" (
		"provider_ref", "provider", "kind", "organization_id", "user_id", "agent_id", "device_id",
		"state", "used_at", "booting_since", "release_attempted_at", "delete_pending_since",
		"desired_state", "started_at", "last_used_at", "session", "image_digest", "arch", "tags", "created_at"
	)
	SELECT
		"provider_ref", "provider", "kind", "organization_id", "user_id", "agent_id", "device_id",
		"state", "used_at", "booting_since", "release_attempted_at", "delete_pending_since",
		"desired_state", "started_at", "last_used_at", "session", "image_digest", "arch", "tags",
		coalesce("created_at", "used_at")
	FROM "sandbox_source" WHERE "provider_ref" = "ref"
	ON CONFLICT ("provider_ref") DO UPDATE SET
		"provider" = coalesce(excluded."provider", "kept"."provider"),
		"organization_id" = excluded."organization_id",
		"user_id" = excluded."user_id",
		"agent_id" = excluded."agent_id",
		"device_id" = excluded."device_id",
		"state" = excluded."state",
		"used_at" = excluded."used_at",
		"booting_since" = excluded."booting_since",
		"release_attempted_at" = excluded."release_attempted_at",
		"delete_pending_since" = excluded."delete_pending_since",
		"desired_state" = excluded."desired_state",
		"started_at" = excluded."started_at",
		"last_used_at" = excluded."last_used_at",
		"session" = excluded."session",
		"image_digest" = excluded."image_digest",
		"arch" = excluded."arch",
		"tags" = excluded."tags",
		"created_at" = coalesce(
			(SELECT "source"."created_at" FROM "sandbox_source" AS "source" WHERE "source"."provider_ref" = "ref"),
			"kept"."created_at"
		);
END
$$;
--> statement-breakpoint
CREATE FUNCTION "sandbox_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	PERFORM "sandbox_mirror_ref"((CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END) ->> TG_ARGV[0]);
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE FUNCTION "sandbox_presence_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "sandbox_presence" USING "sandbox"
		WHERE "sandbox"."id" = "sandbox_presence"."sandbox_id" AND "sandbox"."provider_ref" = OLD."sandbox_name"
			AND "sandbox_presence"."kind" = OLD."kind" AND "sandbox_presence"."holder" = OLD."holder";
	ELSE
		INSERT INTO "sandbox_presence" ("sandbox_id", "kind", "holder", "beat_at")
		SELECT "id", NEW."kind", NEW."holder", NEW."beat_at" FROM "sandbox" WHERE "provider_ref" = NEW."sandbox_name"
		ON CONFLICT ("sandbox_id", "kind", "holder") DO UPDATE SET "beat_at" = excluded."beat_at";
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
INSERT INTO "sandbox" (
	"provider_ref", "provider", "kind", "organization_id", "user_id", "agent_id", "device_id",
	"state", "used_at", "booting_since", "release_attempted_at", "delete_pending_since",
	"desired_state", "started_at", "last_used_at", "session", "image_digest", "arch", "tags", "created_at"
)
SELECT
	"provider_ref", "provider", "kind", "organization_id", "user_id", "agent_id", "device_id",
	"state", "used_at", "booting_since", "release_attempted_at", "delete_pending_since",
	"desired_state", "started_at", "last_used_at", "session", "image_digest", "arch", "tags",
	coalesce("created_at", "used_at")
FROM "sandbox_source";
--> statement-breakpoint
INSERT INTO "sandbox_presence" ("sandbox_id", "kind", "holder", "beat_at")
SELECT "sandbox"."id", "beat"."kind", "beat"."holder", "beat"."beat_at"
FROM "agent_sandbox_beat" AS "beat" INNER JOIN "sandbox" ON "sandbox"."provider_ref" = "beat"."sandbox_name";
--> statement-breakpoint
CREATE TRIGGER "sandbox_mirror" AFTER INSERT OR UPDATE OR DELETE ON "agent_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_mirror"('sandbox_name');
--> statement-breakpoint
CREATE TRIGGER "sandbox_mirror" AFTER INSERT OR UPDATE OR DELETE ON "host_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_mirror"('name');
--> statement-breakpoint
CREATE TRIGGER "sandbox_mirror" AFTER INSERT OR UPDATE OR DELETE ON "sandbox_owner" FOR EACH ROW EXECUTE FUNCTION "sandbox_mirror"('sandbox_name');
--> statement-breakpoint
CREATE TRIGGER "sandbox_mirror" AFTER INSERT OR UPDATE OF "instance_id", "provider" ON "agent_session_sandbox" FOR EACH ROW EXECUTE FUNCTION "sandbox_mirror"('instance_id');
--> statement-breakpoint
CREATE TRIGGER "sandbox_presence_mirror" AFTER INSERT OR UPDATE OR DELETE ON "agent_sandbox_beat" FOR EACH ROW EXECUTE FUNCTION "sandbox_presence_mirror"();
