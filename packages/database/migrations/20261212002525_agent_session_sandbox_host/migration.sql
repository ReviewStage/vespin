UPDATE "agent_session_sandbox" AS "session"
SET
  "provider" = coalesce("agent"."sandbox_provider", 'vercel'),
  "namespace" = CASE WHEN "agent"."sandbox_provider" = 'host' THEN '' ELSE "session"."namespace" END
FROM "agent"
WHERE "agent"."id" = "session"."agent_id";
