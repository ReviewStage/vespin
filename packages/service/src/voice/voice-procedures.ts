import { type MemberDatabase, runAsSystem } from "@repo/database/core/scoped-db";
import { readAgentRouting, readReachedAgent } from "@repo/database/models/agent-store";
import { listRecentMessages } from "@repo/database/models/message-reads";
import { readTaskHeader, type TaskHeader } from "@repo/database/models/task-store";
import { insertVoiceCall } from "@repo/database/models/voice-calls";
import { readAccountName } from "@repo/database/models/workspace-store";
import { hostedOperations } from "@repo/features/contract";
import { causeKind } from "@repo/runtime/effect";
import { Clock, Duration, Effect, Option } from "effect";
import { messageCredentialMissing } from "../agents/coder-host/agent-runtime-choice.js";
import { harnessOf } from "../agents/coder-host/native-runtime.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { SandboxDeleteReach } from "../agents/session-sandboxes.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { outsideTransaction } from "../queues/in-process-delivery.js";
import { createLiveSession, LIVE_INPUT } from "./live-session.js";
import { VOICE_CALL_LIMIT } from "./voice-call-bounds.js";
import { voiceCallDelegations } from "./voice-call-delegations.js";
import { holdVoiceCall } from "./voice-call-hold.js";
import { voiceHistory, voiceInstructions } from "./voice-instructions.js";
import { vespinVoiceKey } from "./voice-key.js";

const VOICE_CALL_JOB = "voice-calls";

export interface VoiceProcedureSeams {
  resolveUserId: UserIdResolver;
  keepAwake: SandboxDeleteReach["keepAwake"];
}

const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agentId: string,
) {
  const agent = yield* hostedStoreOrUnavailable(readReachedAgent(db, agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(db.userId, agentId));

  if (Option.isNone(routing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return {
    agent: agent.value,
    harness: harnessOf(routing.value.runtime),
    payer: routing.value.payer,
  };
});

export function voiceProcedures(seams: VoiceProcedureSeams) {
  const signedIn = hosted.voice.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    open: handle(hostedOperations["voice.open"], function* ({ input, userId, db }) {
      const now = yield* Clock.currentTimeMillis;
      const key = yield* vespinVoiceKey;

      if (Option.isNone(key)) {
        yield* Effect.logWarning("a voice call was refused: VOICE_OPENAI_API_KEY is not set");

        return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      }

      const { agent, harness, payer } = yield* reachedAgent(db, input.agentId);

      if (harness === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);

      const missing = yield* hostedStoreOrUnavailable(messageCredentialMissing(agent, { payer }));

      if (missing !== undefined) return yield* Effect.fail(credentialMissing(missing));

      const recent = yield* hostedStoreOrUnavailable(
        listRecentMessages(
          agent.userId,
          agent.conversationId,
          CODER_TOOL_SET,
          LIVE_INPUT.MAX_MESSAGES,
        ),
      );

      const task =
        agent.taskId === null
          ? Option.none<TaskHeader>()
          : yield* hostedStoreOrUnavailable(readTaskHeader(db, agent.taskId));

      const instructions = voiceInstructions({
        agent,
        taskName: Option.match(task, { onNone: () => "", onSome: (header) => header.name }),
      });

      const name = yield* hostedStoreOrUnavailable(readAccountName(userId));

      const history = voiceHistory(
        recent.ok ? recent.value.map((record) => record.message) : [],
        name ?? "",
      );

      const created = yield* createLiveSession({
        key: key.value,
        offer: input.sdp,
        voice: input.voice,
        instructions,
        history,
      }).pipe(
        Effect.tapError(({ status, code, param }) =>
          Effect.logWarning(
            `The voice session failed with status ${status ?? "none"}: ${code ?? "no code"} ${param ?? "no param"}`,
          ),
        ),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const call = yield* hostedStoreOrUnavailable(
        insertVoiceCall(db, {
          liveSessionId: created.sessionId,
          agentId: agent.id,
          voice: input.voice,
          startedAt: new Date(now),
          leaseUntil: new Date(now + Duration.toMillis(VOICE_CALL_LIMIT.FUNCTION)),
        }),
      );

      yield* seams.keepAwake(
        holdVoiceCall(call, key.value, voiceCallDelegations).pipe(
          Effect.catchCause((cause) =>
            Effect.logError(`a voice call was let go: ${causeKind(cause)}`),
          ),
          Effect.annotateLogs({ callId: call.id }),
          runAsSystem(VOICE_CALL_JOB),
          outsideTransaction,
        ),
      );

      return { callId: call.id, sdp: created.sdp };
    }),
  });
}
