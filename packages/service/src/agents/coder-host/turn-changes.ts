import type { DatabaseServices } from "@repo/database/core/query";
import { accountExperimentOn } from "@repo/database/models/account-store";
import type { Agent } from "@repo/database/models/agent-store";
import { readTurnCheckoutRange } from "@repo/database/models/conversation-rewind";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import type { AgentTurnChangesAnswer } from "@repo/features/agent-wire";
import type { Sandbox, SandboxRegistry } from "@repo/sandbox";
import { EXPERIMENT } from "@repo/settings";
import { Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { CHECKOUT_DIFF_OUTCOME } from "../machine/agent-machine.js";
import { deploymentLifecycle } from "../machine/agent-machines.js";
import type { AgentSandbox } from "../terminal/agent-sandbox.js";
import { checkoutDiffFiles } from "./checkout-diff.js";
import { refusedByMachine } from "./rewind.js";

export const turnChangesOf = /* @__PURE__ */ Effect.fn("web/turnChangesOf")(function* (
  account: string,
  agent: Agent,
  messageId: string,
): Effect.fn.Return<
  AgentTurnChangesAnswer,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | Sandbox | SandboxRegistry | AgentSandbox
> {
  if (!(yield* hostedStoreOrUnavailable(accountExperimentOn(account, EXPERIMENT.TURN_CHANGES)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const range = yield* hostedStoreOrUnavailable(readTurnCheckoutRange(target, messageId));

  if (Option.isNone(range)) return yield* Effect.fail(HOSTED_REFUSAL.CHECKOUT_SNAPSHOT_MISSING);
  const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

  if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.CHECKOUT_SNAPSHOT_MISSING);
  const machines = yield* deploymentLifecycle;

  const diffed = yield* machines
    .diffCheckout(sessionId, range.value)
    .pipe(Effect.mapError(refusedByMachine));

  if (diffed.outcome === CHECKOUT_DIFF_OUTCOME.MISSING) {
    return yield* Effect.fail(HOSTED_REFUSAL.CHECKOUT_SNAPSHOT_MISSING);
  }

  if (diffed.outcome !== CHECKOUT_DIFF_OUTCOME.DIFFED) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  return checkoutDiffFiles(diffed.diff);
});
