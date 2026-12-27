import type { Router } from "@orpc/server";
import type { WireBoundaryInput } from "@repo/wire";
import { Cause, Context, Effect, ErrorReporter, type Layer } from "effect";
import type { HostedContext } from "../orpc/base.js";
import { UndeclaredRefusal } from "../orpc/errors.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "./hosted-client.js";

export interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

export function hostedAnswer<Services>(
  router: Router<HostedContext>,
  services: Layer.Layer<Services>,
  request: Request,
): Effect.Effect<Response> {
  return Effect.gen(function* () {
    const context = yield* Effect.context<Services>().pipe(Effect.provide(services));
    // SAFETY: a test provides only the services its procedures yield, which is all they read of the web runtime's.
    const webServices = context as Context.Context<WebServices>;
    const undeclared: UndeclaredRefusal[] = [];

    const recorder = ErrorReporter.make(({ cause }) => {
      const defect = Cause.squash(cause);

      if (defect instanceof UndeclaredRefusal) undeclared.push(defect);
    });

    const reporters = Context.get(webServices, ErrorReporter.CurrentErrorReporters);

    const watched = Context.add(
      webServices,
      ErrorReporter.CurrentErrorReporters,
      new Set([...reporters, recorder]),
    );

    const response = yield* Effect.promise(() => hostedFetchAsClient(router)(request, watched));
    const [first] = undeclared;

    if (first !== undefined) return yield* Effect.die(first);

    return response;
  });
}
