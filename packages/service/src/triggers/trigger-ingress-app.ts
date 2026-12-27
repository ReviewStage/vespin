import type { DatabaseServices } from "@repo/database/core/query";
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import { Clock, Effect, Layer, Option } from "effect";
import { HttpRouter, type HttpServerResponse } from "effect/http";
import { cadenceOrUnavailable } from "../automations/automation-cadence.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { type WebhookCredential, webhookIngress } from "../intake/webhook-ingress.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import type { LinearApp } from "./linear/linear-app-config.js";
import { linearTriggerSource } from "./linear/linear-trigger-source.js";
import type { SentryApp } from "./sentry/sentry-app-config.js";
import { sentryTriggerSource } from "./sentry/sentry-trigger-source.js";
import { queueIntegrationEvent } from "./trigger-queue.js";
import type { TriggerSource, WebhookDelivery } from "./trigger-source.js";

const MAXIMUM_DELIVERY_BYTES = 1024 * 1024;

type TriggerSourceServices = SentryApp | LinearApp;

const TRIGGER_SOURCES = {
  [TRIGGER_PROVIDER.SENTRY]: sentryTriggerSource,
  [TRIGGER_PROVIDER.LINEAR]: linearTriggerSource,
} as const satisfies Partial<Record<TriggerProvider, TriggerSource<TriggerSourceServices>>>;

function deliveryEndpoint(source: TriggerSource<TriggerSourceServices>) {
  const accepted = source.acceptedStatus ?? HOSTED_HTTP_STATUS.ACCEPTED;

  const handle = Effect.fnUntraced(function* (
    delivery: WebhookDelivery,
  ): Effect.fn.Return<HttpServerResponse.HttpServerResponse, HostedRefusal, DatabaseServices> {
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

  return webhookIngress<WebhookCredential, DatabaseServices | TriggerSourceServices>({
    signature: source.signature,
    maximumBytes: MAXIMUM_DELIVERY_BYTES,
    credential: () =>
      Effect.flatMap(
        source.secret,
        Option.match({
          onNone: () => Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
          onSome: (secret) => Effect.succeed({ secret }),
        }),
      ),
    ...(source.parse === undefined ? undefined : { parse: source.parse }),
    deliveryId: source.deliveryId,
    handle,
  }).pipe(Effect.withSpan("web/triggerIngressEndpoint"));
}

export function triggerIngressApp(): WebRoutes<DatabaseServices | TriggerSourceServices> {
  const deliveries = Object.values(TRIGGER_SOURCES).map((source) =>
    HttpRouter.add(ANY_METHOD, source.path, hostedRefusing(deliveryEndpoint(source))),
  );

  return Layer.mergeAll(hostedNotFoundRoute, ...deliveries);
}
