import type { Database } from "@repo/database/core/query";
import { Effect, Layer, type Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_HTTP_STATUS, jsonResponse } from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { cronCall } from "./cron-call.js";

const handleScheduledCall = /* @__PURE__ */ Effect.fn("web/handleScheduledCall")(function* <
  A extends object,
  E,
  R,
>(
  request: Request,
  name: string,
  cronSecret: Redacted.Redacted | undefined,
  job: (request: Request) => Effect.Effect<A, E, R>,
): Effect.fn.Return<Response, E, R | Database> {
  return yield* cronCall(
    request,
    "GET",
    cronSecret,
    name,
    Effect.map(job(request), (answer) => jsonResponse(HOSTED_HTTP_STATUS.OK, answer)),
  );
});

export function scheduledCallApp<A extends object, E, R>(
  path: HttpRouter.PathInput,
  name: string,
  job: (request: Request) => Effect.Effect<A, E, R>,
): WebRoutes<R | Database | HostedEnvironment> {
  const answer = Effect.fn("web/scheduledCallEffect")(function* (request: Request) {
    const environment = yield* HostedEnvironment;

    return yield* handleScheduledCall(request, name, environment.cronSecret, job);
  });

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, path, effectPassthrough(answer)),
    hostedNotFoundRoute,
  );
}
