import { timingSafeEqual } from "node:crypto";
import type { Database } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import { Effect, Redacted } from "effect";
import { errorResponse, HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";

const BEARER_PREFIX = "Bearer ";

function bearerMatchesSecret(request: Request, secret: Redacted.Redacted): boolean {
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  const offered = Buffer.from(authorization);
  const wanted = Buffer.from(`${BEARER_PREFIX}${Redacted.value(secret).trim()}`);

  return (
    wanted.length > BEARER_PREFIX.length &&
    offered.length === wanted.length &&
    timingSafeEqual(offered, wanted)
  );
}

export function cronCall<E, R>(
  request: Request,
  method: string,
  cronSecret: Redacted.Redacted | undefined,
  job: string,
  run: Effect.Effect<Response, E, R>,
): Effect.Effect<Response, E, R | Database> {
  if (request.method !== method) {
    return Effect.succeed(
      errorResponse(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
    );
  }

  if (cronSecret === undefined) {
    return Effect.succeed(
      errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
    );
  }

  if (!bearerMatchesSecret(request, cronSecret)) {
    return Effect.succeed(
      errorResponse(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
    );
  }

  return run.pipe(runAsSystem(job));
}
