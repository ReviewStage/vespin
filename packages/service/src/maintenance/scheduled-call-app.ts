import type { Viewer } from "@repo/wire";
import { Effect, Layer, type Redacted, Result } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { admittedCronCall, HOSTED_HTTP_STATUS, jsonResponse } from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

const handleScheduledCall = /* @__PURE__ */ Effect.fn("web/handleScheduledCall")(function* <
  A extends object,
  E,
  R,
>(
  request: Request,
  name: string,
  cronSecret: Redacted.Redacted | undefined,
  job: (request: Request, viewer: Viewer) => Effect.Effect<A, E, R>,
): Effect.fn.Return<Response, E, R> {
  const viewer = admittedCronCall(request, "GET", cronSecret, name);

  if (Result.isFailure(viewer)) return viewer.failure;

  return jsonResponse(HOSTED_HTTP_STATUS.OK, yield* job(request, viewer.success));
});

export function scheduledCallApp<A extends object, E, R>(
  path: HttpRouter.PathInput,
  name: string,
  job: (request: Request, viewer: Viewer) => Effect.Effect<A, E, R>,
): WebRoutes<R | HostedEnvironment> {
  const answer = Effect.fn("web/scheduledCallEffect")(function* (request: Request) {
    const environment = yield* HostedEnvironment;

    return yield* handleScheduledCall(request, name, environment.cronSecret, job);
  });

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, path, effectPassthrough(answer)),
    hostedNotFoundRoute,
  );
}
