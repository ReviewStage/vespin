import type { DatabaseServices } from "@repo/database/core/query";
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import { cadenceOrUnavailable } from "../automations/automation-cadence.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import type { LinearApp } from "./linear/linear-app-config.js";
import { linearTriggerSource } from "./linear/linear-trigger-source.js";
import type { SentryApp } from "./sentry/sentry-app-config.js";
import { sentryTriggerSource } from "./sentry/sentry-trigger-source.js";
import { queueIntegrationEvent } from "./trigger-queue.js";
import {
  TRIGGER_VERIFICATION,
  type TriggerDelivery,
  type TriggerSource,
} from "./trigger-source.js";

const MAXIMUM_DELIVERY_BYTES = 1024 * 1024;

type TriggerSourceServices = SentryApp | LinearApp;

const TRIGGER_SOURCES = {
  [TRIGGER_PROVIDER.SENTRY]: sentryTriggerSource,
  [TRIGGER_PROVIDER.LINEAR]: linearTriggerSource,
} as const satisfies Partial<Record<TriggerProvider, TriggerSource<TriggerSourceServices>>>;

function deliveryEndpoint(source: TriggerSource<TriggerSourceServices>) {
  return Effect.fn("web/triggerIngressEndpoint")(function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest | DatabaseServices | TriggerSourceServices
  > {
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (request.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const accepted = source.acceptedStatus ?? HOSTED_HTTP_STATUS.ACCEPTED;
    const body = yield* readBodyBytesEffect(MAXIMUM_DELIVERY_BYTES);
    const headers = request.headers;
    const verification = yield* source.verify({ headers }, body);

    if (verification === TRIGGER_VERIFICATION.UNCONFIGURED) {
      return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    }

    if (verification !== TRIGGER_VERIFICATION.VALID) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    const delivery: TriggerDelivery = { headers, body, payload: yield* parseJsonBytes(body) };

    if (
      source.lifecycle !== undefined &&
      (yield* hostedStoreOrUnavailable(source.lifecycle(delivery)))
    ) {
      return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, { queued: 0 });
    }

    const workspace = yield* hostedStoreOrUnavailable(source.workspaceOf(delivery));

    if (Option.isNone(workspace)) {
      return hostedJsonResponse(accepted, { queued: 0 });
    }

    const firedAt = yield* Clock.currentTimeMillis;
    let queued = 0;

    for (const event of source.normalize(delivery)) {
      queued += yield* cadenceOrUnavailable(
        queueIntegrationEvent(source.provider, workspace.value, event, firedAt),
      );
    }

    return hostedJsonResponse(accepted, { queued });
  });
}

export function triggerIngressApp(): WebRoutes<DatabaseServices | TriggerSourceServices> {
  const deliveries = Object.values(TRIGGER_SOURCES).map((source) =>
    HttpRouter.add(ANY_METHOD, source.path, hostedRefusing(deliveryEndpoint(source)())),
  );

  return Layer.mergeAll(hostedNotFoundRoute, ...deliveries);
}
