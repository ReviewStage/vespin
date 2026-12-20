import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import { cancelAgentWakeup } from "@repo/database/models/agent-wakeups";
import {
  REWIND_REFUSAL,
  readRewindable,
  rewindConversation,
} from "@repo/database/models/conversation-rewind";
import { standsBeforeSwitch } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { listStandingVoiceCalls } from "@repo/database/models/voice-calls";
import { LOCAL_AGENT_REFUSAL } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  HOST_REMOVED_REFUSAL,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  localAgentRefused,
} from "../../http/http-effect.js";
import { LaunchRefused } from "../machine/agent-machine.js";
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

export function refusedByMachine(cause: unknown): HostedRefusal {
  if (cause instanceof LaunchRefused && cause.deviceRemoved === true) return HOST_REMOVED_REFUSAL;

  if (cause instanceof LaunchRefused && cause.deviceAway === true) {
    return localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY);
  }

  return HOSTED_REFUSAL.UNAVAILABLE;
}

export const rewoundAgent = /* @__PURE__ */ Effect.fn("web/rewoundAgent")(function* (
  account: string,
  agent: Agent,
  messageId: string,
  restoreFiles = false,
): Effect.fn.Return<
  void,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry | AgentSandbox
> {
  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const calls = yield* hostedStoreOrUnavailable(listStandingVoiceCalls(account, agent.id));

  if (calls.length > 0) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  if (restoreFiles) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const rewindable = yield* hostedStoreOrUnavailable(readRewindable(target, messageId));

  if (Result.isFailure(rewindable)) {
    return yield* Effect.fail(REFUSAL_OF_REWIND[rewindable.failure]);
  }

  if (yield* hostedStoreOrUnavailable(standsBeforeSwitch(target, messageId))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  yield* stoppedForRewind(agent);
  const cut = yield* hostedStoreOrUnavailable(rewindConversation(target, messageId));

  if (Result.isFailure(cut)) return yield* Effect.fail(REFUSAL_OF_REWIND[cut.failure]);
  yield* stoppedForRewind(agent).pipe(
    Effect.catch((refusal) =>
      Effect.logWarning(`a rewound agent was not stopped again: ${refusal.error}`),
    ),
  );
});
