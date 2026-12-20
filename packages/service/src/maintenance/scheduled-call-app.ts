import { Effect, Layer, type Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { cronCallRefusal, HOSTED_HTTP_STATUS, jsonResponse } from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

const handleScheduledCall = /* @__PURE__ */ Effect.fn("web/handleScheduledCall")(function* <
  A extends object,
  E,
  R,
>(
  request: Request,
  cronSecret: Redacted.Redacted | undefined,
  job: (request: Request) => Effect.Effect<A, E, R>,
): Effect.fn.Return<Response, E, R> {
  const refused = cronCallRefusal(request, "GET", cronSecret);

  if (refused !== undefined) return refused;

  return jsonResponse(HOSTED_HTTP_STATUS.OK, yield* job(request));
});

export function scheduledCallApp<A extends object, E, R>(
  path: HttpRouter.PathInput,
  job: (request: Request) => Effect.Effect<A, E, R>,
): WebRoutes<R | HostedEnvironment> {
  const answer = Effect.fn("web/scheduledCallEffect")(function* (request: Request) {
    const environment = yield* HostedEnvironment;

    return yield* handleScheduledCall(request, environment.cronSecret, job);
  });

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, path, effectPassthrough(answer)),
    hostedNotFoundRoute,
  );
}
