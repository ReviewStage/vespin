import type { RunnerPictureAnswer } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import { CONVERSATION_PICTURE_BOUNDS } from "@repo/features/conversation-picture-wire";
import { HTTP_METHOD } from "@repo/wire";
import { Duration, Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  readBodyBytesEffect,
} from "../../http/http-effect.js";
import { createRateBrake, type RateBrake } from "../../http/rate-brake.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { RATE_LIMIT_SCOPE } from "../../observability/rejections.js";
import { ANY_METHOD, type WebRoutes } from "../../route.js";
import { keepPictureNote } from "../../storage/attachment-keeps.js";
import { admitRunnerRequest } from "../workspace-mcp/bearer.js";

export const RUNNER_PICTURES_PATH = "/api/agents/runner-pictures";

const RUNNER_PICTURES_BRAKE = {
  scope: RATE_LIMIT_SCOPE.RUNNER_PICTURES,
  windowMs: Duration.toMillis(Duration.minutes(10)),
  maxRequestsPerWindow: 300,
  maxTrackedUsers: 10_000,
} as const;

const runnerPicturesEndpoint = /* @__PURE__ */ Effect.fn("web/runnerPicturesEndpoint")(function* (
  brake: RateBrake,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  HttpServerRequest.HttpServerRequest | DatabaseServices
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const { target } = (yield* admitRunnerRequest(request)).runner;

  if (!(yield* brake.check(target.conversationId))) {
    return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
  }

  const bytes = yield* readBodyBytesEffect(CONVERSATION_PICTURE_BOUNDS.MAX_IMAGE_BYTES);

  const note = yield* keepPictureNote(target, bytes).pipe(
    Effect.tapError(logStoreFailure),
    Effect.mapError((): HostedRefusal => HOSTED_REFUSAL.UNAVAILABLE),
  );

  return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, note satisfies RunnerPictureAnswer);
});

export function runnerPicturesApp(): WebRoutes<DatabaseServices> {
  const endpoint = runnerPicturesEndpoint(createRateBrake(RUNNER_PICTURES_BRAKE));

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, RUNNER_PICTURES_PATH, hostedRefusing(endpoint)),
    hostedNotFoundRoute,
  );
}
