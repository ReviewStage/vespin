import type { Database } from "@repo/database/core/query";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_HTTP_STATUS, jsonResponse } from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { cronCall } from "./cron-call.js";

export function scheduledCallApp<A extends object, E, R>(
  path: HttpRouter.PathInput,
  name: string,
  job: () => Effect.Effect<A, E, R>,
): WebRoutes<R | Database | HostedEnvironment> {
  const answer = Effect.fn("web/scheduledCallEffect")(function* (request: Request) {
    const environment = yield* HostedEnvironment;

    return yield* cronCall(
      request,
      "GET",
      environment.cronSecret,
      name,
      Effect.map(job(), (answer) => jsonResponse(HOSTED_HTTP_STATUS.OK, answer)),
    );
  });

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, path, effectPassthrough(answer)),
    hostedNotFoundRoute,
  );
}
