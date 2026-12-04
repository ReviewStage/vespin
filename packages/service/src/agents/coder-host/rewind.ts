import type { DatabaseServices } from "@repo/database/core/query";
import { accountExperimentOn } from "@repo/database/models/account-store";
import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import { cancelAgentWakeup } from "@repo/database/models/agent-wakeups";
import {
  REWIND_REFUSAL,
  readRewindable,
  readRewindSnapshot,
  rewindConversation,
} from "@repo/database/models/conversation-rewind";
import { standsBeforeSwitch } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { listStandingVoiceCalls } from "@repo/database/models/voice-calls";
import type { ConversationTarget } from "@repo/database/models/writer";
import { LOCAL_AGENT_REFUSAL } from "@repo/features/agent-wire";
import type { CheckoutRestoreSnapshot } from "@repo/features/checkout-restore";
import type { Sandbox } from "@repo/sandbox";
import { EXPERIMENT } from "@repo/settings";
import { Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  HOST_REMOVED_REFUSAL,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  localAgentRefused,
} from "../../http/http-effect.js";
import { admitsPlanWriter, controlsAgent } from "../agent-reach.js";
import { LaunchRefused, RESTORE_OUTCOME } from "../machine/agent-machine.js";
import { deploymentLifecycle } from "../machine/agent-machines.js";
import type { AgentSandbox } from "../terminal/agent-sandbox.js";
import { harnessOf } from "./native-runtime.js";
import { runnerHalted } from "./runtime-sessions.js";

const REFUSAL_OF_REWIND = {
  [REWIND_REFUSAL.NOT_FOUND]: HOSTED_REFUSAL.NOT_FOUND,
  [REWIND_REFUSAL.INSIDE_TURN]: HOSTED_REFUSAL.INVALID_REQUEST,
  [REWIND_REFUSAL.BUSY]: HOSTED_REFUSAL.UNAVAILABLE,
} as const;

const stoppedForRewind = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  yield* hostedStoreOrUnavailable(cancelAgentWakeup(agent.id));
  const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

  if (sessionId === undefined) return;
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));
  const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

  if (runtime === undefined) return;

  if (!(yield* runnerHalted(agent, runtime, sessionId))) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }
});

const restorePointOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  target: ConversationTarget,
  messageId: string,
): Effect.fn.Return<CheckoutRestoreSnapshot, HostedRefusal, DatabaseServices> {
  const snapshot = yield* hostedStoreOrUnavailable(readRewindSnapshot(target, messageId));

  if (Option.isNone(snapshot)) return yield* Effect.fail(HOSTED_REFUSAL.CHECKOUT_SNAPSHOT_MISSING);

  return snapshot.value;
});

export function refusedByMachine(cause: unknown): HostedRefusal {
  if (cause instanceof LaunchRefused && cause.deviceRemoved === true) return HOST_REMOVED_REFUSAL;

  if (cause instanceof LaunchRefused && cause.deviceAway === true) {
    return localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY);
  }

  return HOSTED_REFUSAL.UNAVAILABLE;
}

const restoredForRewind = /* @__PURE__ */ Effect.fnUntraced(function* (
  target: ConversationTarget,
  snapshot: CheckoutRestoreSnapshot,
): Effect.fn.Return<
  void,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | Sandbox | AgentSandbox
> {
  const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

  if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.CHECKOUT_SNAPSHOT_MISSING);
  const machines = yield* deploymentLifecycle;

  const outcome = yield* machines
    .restoreCheckout(sessionId, snapshot)
    .pipe(Effect.mapError(refusedByMachine));

  if (outcome === RESTORE_OUTCOME.MISSING) {
    return yield* Effect.fail(HOSTED_REFUSAL.CHECKOUT_SNAPSHOT_MISSING);
  }

  if (outcome === RESTORE_OUTCOME.UNSUPPORTED) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (outcome === RESTORE_OUTCOME.FAILED) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
});

export const rewoundAgent = /* @__PURE__ */ Effect.fn("web/rewoundAgent")(function* (
  account: string,
  agent: Agent,
  messageId: string,
  restoreFiles = false,
): Effect.fn.Return<
  void,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | Sandbox | AgentSandbox
> {
  if (!controlsAgent(account, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* admitsPlanWriter(account, agent);

  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const calls = yield* hostedStoreOrUnavailable(listStandingVoiceCalls(account, agent.id));

  if (calls.length > 0) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  if (
    restoreFiles &&
    !(yield* hostedStoreOrUnavailable(accountExperimentOn(account, EXPERIMENT.REWIND_FILES)))
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const rewindable = yield* hostedStoreOrUnavailable(readRewindable(target, messageId));

  if (Result.isFailure(rewindable)) {
    return yield* Effect.fail(REFUSAL_OF_REWIND[rewindable.failure]);
  }

  if (yield* hostedStoreOrUnavailable(standsBeforeSwitch(target, messageId))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const snapshot = restoreFiles ? yield* restorePointOf(target, messageId) : undefined;
  yield* stoppedForRewind(agent);

  if (snapshot !== undefined) yield* restoredForRewind(target, snapshot);
  const cut = yield* hostedStoreOrUnavailable(rewindConversation(target, messageId));

  if (Result.isFailure(cut)) return yield* Effect.fail(REFUSAL_OF_REWIND[cut.failure]);
  yield* stoppedForRewind(agent).pipe(
    Effect.catch((refusal) =>
      Effect.logWarning(`a rewound agent was not stopped again: ${refusal.error}`),
    ),
  );
});
