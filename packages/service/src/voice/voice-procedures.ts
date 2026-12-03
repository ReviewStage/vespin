import { readAgentRouting, readVisibleAgent } from "@repo/database/models/agent-store";
import { listRecentMessages } from "@repo/database/models/message-reads";
import { readTaskHeader, type TaskHeader } from "@repo/database/models/task-store";
import { deleteVoiceCall, insertVoiceCall } from "@repo/database/models/voice-calls";
import { Clock, Effect, Option } from "effect";
import { openAiKeyMiddleware } from "../accounts/openai-key-middleware.js";
import { admitsPlanWriter, controlsAgent } from "../agents/agent-reach.js";
import { harnessOf } from "../agents/coder-host/native-runtime.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { createLiveSession, LIVE_INPUT } from "./live-session.js";
import { VOICE_CALL_LEASE } from "./voice-call-bounds.js";
import { VoiceCallLeases } from "./voice-call-lease.js";
import { voiceHistory, voiceInstructions } from "./voice-instructions.js";

const MS_PER_SECOND = 1_000;

export interface VoiceProcedureSeams {
  resolveUserId: UserIdResolver;
}

const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, agentId: string) {
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(userId, agentId));

  if (Option.isNone(routing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { agent: agent.value, harness: harnessOf(routing.value.runtime) };
});

export function voiceProcedures(seams: VoiceProcedureSeams) {
  const signedIn = hosted.voice.use(accountMiddleware(seams.resolveUserId));

  return {
    open: signedIn.open.use(openAiKeyMiddleware).effect(function* ({ input, context }) {
      const { agent, harness } = yield* reachedAgent(context.userId, input.agentId);

      if (harness === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);

      if (!controlsAgent(context.userId, agent)) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      yield* admitsPlanWriter(context.userId, agent);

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
          : yield* hostedStoreOrUnavailable(readTaskHeader(context.userId, agent.taskId));

      const instructions = voiceInstructions({
        agent,
        taskName: Option.match(task, { onNone: () => "", onSome: (header) => header.name }),
      });

      const history = voiceHistory(recent.ok ? recent.value.map((record) => record.message) : []);

      const created = yield* createLiveSession({
        key: context.openAiKey,
        offer: input.sdp,
        voice: input.voice,
        instructions,
        history,
      }).pipe(
        Effect.tapError((failed) =>
          Effect.logWarning(`The voice session failed with status ${failed.status ?? "none"}`),
        ),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const now = yield* Clock.currentTimeMillis;

      const call = yield* hostedStoreOrUnavailable(
        insertVoiceCall({
          liveSessionId: created.sessionId,
          callerId: context.userId,
          agentId: agent.id,
          voice: input.voice,
          startedAt: new Date(now),
          leaseUntil: new Date(now + VOICE_CALL_LEASE.MAX_DURATION_SECONDS * MS_PER_SECOND),
        }),
      );

      const leases = yield* VoiceCallLeases;

      yield* leases
        .publish({ callId: call.id, callerId: call.callerId, epoch: call.leaseEpoch })
        .pipe(
          Effect.tapError((failed) =>
            Effect.logWarning(`A voice call's first lease was not published: ${failed.reason}`),
          ),
          Effect.catch(() =>
            Effect.andThen(
              hostedStoreOrUnavailable(deleteVoiceCall(call.callerId, call.id)),
              Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
            ),
          ),
        );

      return { callId: call.id, sdp: created.sdp };
    }),
  };
}
