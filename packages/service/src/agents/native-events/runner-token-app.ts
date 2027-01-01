import { RUNNER_TOKEN_QUERY, type RunnerTokenAnswer } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  readAgentHeaderOfConversation,
  readAgentRouting,
  touchAgentRunnerLaunchedAt,
} from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { planPayerOf } from "@repo/features/harness-spec";
import { HTTP_METHOD } from "@repo/wire";
import { DateTime, Duration, Effect, Layer, Option, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import {
  CHATGPT_ACCESS,
  type ChatGptAccess,
  refreshChatGptAccess,
} from "../../accounts/chatgpt-credentials.js";
import { HostedEnvironment } from "../../environment.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { createRateBrake, type RateBrake } from "../../http/rate-brake.js";
import { RATE_LIMIT_SCOPE } from "../../observability/rejections.js";
import { ANY_METHOD, type WebRoutes } from "../../route.js";
import { CODEX_TOKEN_MARGIN } from "../coder-host/codex-sessions.js";
import { runsInSandbox } from "../machine/in-sandbox.js";
import { admitRunnerRequest } from "../workspace-mcp/bearer.js";

export const RUNNER_TOKEN_PATH = HOSTED_SERVICE_PATH.RUNNER_TOKEN;

const RUNNER_TOKEN_BRAKE = {
  scope: RATE_LIMIT_SCOPE.RUNNER_TOKEN,
  windowMs: Duration.toMillis(Duration.minutes(10)),
  maxRequestsPerWindow: 20,
  maxTrackedUsers: 10_000,
} as const;

const REFUSAL_OF_ACCESS = {
  [CHATGPT_ACCESS.NONE]: HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT,
  [CHATGPT_ACCESS.SIGNED_OUT]: HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT,
  [CHATGPT_ACCESS.UNREADABLE]: HOSTED_REFUSAL.UNAVAILABLE,
  [CHATGPT_ACCESS.UNREACHABLE]: HOSTED_REFUSAL.AGENT_PLAN_UNREACHABLE,
  [CHATGPT_ACCESS.LIMIT_REACHED]: HOSTED_REFUSAL.AGENT_PLAN_LIMIT_REACHED,
  [CHATGPT_ACCESS.INELIGIBLE]: HOSTED_REFUSAL.AGENT_PLAN_INELIGIBLE,
} as const satisfies Record<Exclude<ChatGptAccess["outcome"], "ready">, HostedRefusal>;

const runnerTokenEndpoint = /* @__PURE__ */ Effect.fn("web/runnerTokenEndpoint")(function* (
  brake: RateBrake,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  HttpServerRequest.HttpServerRequest | DatabaseServices | HostedEnvironment | HttpClient.HttpClient
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const { db, runner } = yield* admitRunnerRequest(request);
  const { target, launch } = runner;

  const agent = yield* hostedStoreOrUnavailable(
    readAgentHeaderOfConversation(target.userId, target.conversationId),
  );

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(target.userId, agent.value.id));

  const codex = Option.getOrUndefined(
    Option.filter(routing, (row) => planPayerOf(row.runtime) === AGENT_PAYER.CHATGPT_SUBSCRIPTION),
  );

  const onPlan = runsInSandbox(agent.value) && codex?.payer === AGENT_PAYER.CHATGPT_SUBSCRIPTION;

  if (!onPlan) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

  if (!(yield* brake.check(agent.value.id))) {
    return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
  }

  const environment = yield* HostedEnvironment;
  const keys = environment.providerKeyEncryptionKeys;
  const ring = parseKeyRing(keys);

  if (Result.isFailure(ring)) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  const renew = new URL(request.url).searchParams.has(RUNNER_TOKEN_QUERY.RENEW);
  const fetchedAt = yield* DateTime.nowAsDate;

  const access = yield* hostedStoreOrUnavailable(
    refreshChatGptAccess(
      target.userId,
      agent.value.organizationId,
      ring.success,
      renew ? Duration.infinity : CODEX_TOKEN_MARGIN,
      codex.subscriptionId ?? undefined,
    ),
  );

  if (access.outcome !== CHATGPT_ACCESS.READY) {
    return yield* Effect.fail(REFUSAL_OF_ACCESS[access.outcome]);
  }

  yield* hostedStoreOrUnavailable(
    touchAgentRunnerLaunchedAt(db, agent.value.id, launch, fetchedAt),
  );

  const { chatgptAccountId } = access.plan;

  const answer: RunnerTokenAnswer = {
    accessToken: Redacted.value(access.accessToken),
    ...(chatgptAccountId === undefined ? undefined : { chatgptAccountId }),
  };

  return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, answer);
});

export function runnerTokenApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient
> {
  const endpoint = runnerTokenEndpoint(createRateBrake(RUNNER_TOKEN_BRAKE));

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, RUNNER_TOKEN_PATH, hostedRefusing(endpoint)),
    hostedNotFoundRoute,
  );
}
