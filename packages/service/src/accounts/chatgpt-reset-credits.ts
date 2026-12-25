import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, setPlanStatus } from "@repo/database/models/provider-key-store";
import { releasePlanWaitedTurns } from "@repo/database/models/turn-state";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  RESET_CREDIT_OUTCOME,
  type ResetCreditOutcome,
} from "@repo/features/provider-key-wire";
import { DateTime, Effect, Record as EffectRecord, Option, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { handWaitedTurnsOn } from "../agents/coder-host/steer.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import {
  CHATGPT_ACCESS,
  OPENAI_CALL_TIMEOUT,
  refreshChatGptAccess,
} from "./chatgpt-credentials.js";
import { asPlan, rereadPlanUsage } from "./chatgpt-usage.js";
import { readWithinWait } from "./plan-usage-refresh.js";

const CONSUME_URL = "https://chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume";

const HTTP_OK = 200;

const OUTCOME_OF_CODE = {
  reset: RESET_CREDIT_OUTCOME.RESET,
  nothing_to_reset: RESET_CREDIT_OUTCOME.NOTHING_TO_RESET,
  no_credit: RESET_CREDIT_OUTCOME.NO_CREDIT,
  already_redeemed: RESET_CREDIT_OUTCOME.ALREADY_REDEEMED,
} as const satisfies Record<string, ResetCreditOutcome>;

const ConsumeAnswerSchema = Schema.Struct({
  code: Schema.Literals(EffectRecord.keys(OUTCOME_OF_CODE)),
});

const LIFTED: ReadonlySet<ResetCreditOutcome> = new Set([
  RESET_CREDIT_OUTCOME.RESET,
  RESET_CREDIT_OUTCOME.ALREADY_REDEEMED,
  RESET_CREDIT_OUTCOME.NOTHING_TO_RESET,
]);

const consumed = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  ring: KeyRing,
  subscriptionId: string,
  idempotencyKey: string,
  creditId: string | undefined,
) {
  const access = yield* refreshChatGptAccess(
    userId,
    workspaceId,
    ring,
    undefined,
    subscriptionId,
    true,
  );

  if (access.outcome !== CHATGPT_ACCESS.READY) return Option.none<ResetCreditOutcome>();
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(CONSUME_URL).pipe(
    HttpClientRequest.bodyJsonUnsafe({
      redeem_request_id: idempotencyKey,
      ...(creditId === undefined ? undefined : { credit_id: creditId }),
    }),
  );

  const answered = yield* client.execute(asPlan(request, access)).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.map(response.json, Option.some)
        : Effect.succeed(Option.none()),
    ),
    Effect.scoped,
    Effect.timeout(OPENAI_CALL_TIMEOUT),
    Effect.orElseSucceed(() => Option.none<unknown>()),
  );

  return Option.flatMap(answered, (body) =>
    Option.map(
      Schema.decodeUnknownOption(ConsumeAnswerSchema)(body),
      (read): ResetCreditOutcome => OUTCOME_OF_CODE[read.code],
    ),
  );
});

export const spentResetCredit = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  ring: KeyRing,
  subscriptionId: string,
  idempotencyKey: string,
) {
  const plans = yield* hostedStoreOrUnavailable(
    listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CHATGPT_OAUTH),
  );

  const plan = plans.find((row) => row.id === subscriptionId);

  if (plan === undefined) return Option.none<ResetCreditOutcome>();
  const savedBy = yield* DateTime.nowAsDate;
  const soonest = plan.resetCredits?.credits?.[0]?.id;

  const outcome = yield* consumed(
    userId,
    plan.organizationId,
    ring,
    subscriptionId,
    idempotencyKey,
    soonest,
  );

  if (Option.isNone(outcome)) return outcome;

  if (!LIFTED.has(outcome.value)) {
    yield* rereadPlanUsage(userId, ring, plan);

    return outcome;
  }

  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    setPlanStatus({
      userId,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      status: PROVIDER_KEY_STATUS.VERIFIED,
      limitResetsAt: undefined,
      savedBy,
      now,
      subscriptionId,
    }),
  );
  yield* readWithinWait(rereadPlanUsage(userId, ring, plan));
  const released = yield* hostedStoreOrUnavailable(releasePlanWaitedTurns(userId, now));
  yield* hostedStoreOrUnavailable(handWaitedTurnsOn(released));

  return outcome;
});
