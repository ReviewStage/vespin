import { createHash } from "node:crypto";
import type { Database } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import { HTTP_METHOD, type UnparsedWireValue } from "@repo/wire";
import { Clock, Effect, type Redacted } from "effect";
import { HttpServerRequest, type HttpServerResponse } from "effect/http";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import {
  type HmacSignature,
  hmacVerifier,
  type WebhookDelivery,
  type WebhookRequest,
} from "../triggers/trigger-source.js";
import { webhookMeasured } from "./webhook-metrics.js";

type Answer = HttpServerResponse.HttpServerResponse;

export interface WebhookCredential {
  readonly secret: Redacted.Redacted;
}

export interface WebhookSource<Credential extends WebhookCredential, Services> {
  readonly signature: HmacSignature;
  readonly maximumBytes: number;
  readonly retryHeader?: string;
  readonly unsignedHandshake?: (
    request: HttpServerRequest.HttpServerRequest,
    body: Uint8Array,
  ) => Effect.Effect<Answer | undefined>;
  readonly credential: (
    request: HttpServerRequest.HttpServerRequest,
  ) => Effect.Effect<Credential, HostedRefusal, Services>;
  readonly refusedWarning?: string;
  readonly answeredUnparsed?: (request: WebhookRequest) => Effect.Effect<Answer | undefined>;
  readonly parse?: (
    request: WebhookRequest,
    body: Uint8Array,
  ) => Effect.Effect<UnparsedWireValue, HostedRefusal>;
  readonly deliveryId: (request: WebhookRequest, payload: UnparsedWireValue) => string | undefined;
  readonly handle: (
    delivery: WebhookDelivery,
    credential: Credential,
  ) => Effect.Effect<Answer, HostedRefusal, Services>;
}

export function webhookJob(source: string): string {
  return `${source}-webhook`;
}

export function webhookIngress<Credential extends WebhookCredential, Services>(
  source: WebhookSource<Credential, Services>,
): Effect.Effect<Answer, HostedRefusal, Services | Database | HttpServerRequest.HttpServerRequest> {
  const signedViewer = hmacVerifier(source.signature);

  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (request.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const body = yield* readBodyBytesEffect(source.maximumBytes);
    const greeted = yield* source.unsignedHandshake?.(request, body) ?? Effect.undefined;

    if (greeted !== undefined) return greeted;
    const credential = yield* source.credential(request);
    const now = yield* Clock.currentTimeMillis;
    const viewer = signedViewer(request, body, credential.secret, now);

    if (viewer === undefined) {
      if (source.refusedWarning !== undefined) yield* Effect.logWarning(source.refusedWarning);

      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    const { headers } = request;
    const unread = yield* source.answeredUnparsed?.({ headers }) ?? Effect.undefined;

    if (unread !== undefined) return unread;
    const payload = yield* source.parse?.({ headers }, body) ?? parseJsonBytes(body);

    const id =
      source.deliveryId({ headers }, payload) ?? createHash("sha256").update(body).digest("hex");

    return yield* source.handle({ viewer, id, headers, payload }, credential);
  }).pipe(
    runAsSystem(webhookJob(source.signature.source)),
    webhookMeasured(source.signature.source, source.retryHeader),
  );
}
