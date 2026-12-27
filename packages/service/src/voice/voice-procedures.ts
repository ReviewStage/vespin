import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readAgentRouting, readReachedAgent } from "@repo/database/models/agent-store";
import { listRecentMessages } from "@repo/database/models/message-reads";
import { readTaskHeader, type TaskHeader } from "@repo/database/models/task-store";
import { deleteVoiceCall, insertVoiceCall } from "@repo/database/models/voice-calls";
import { readAccountName } from "@repo/database/models/workspace-store";
import { hostedOperations } from "@repo/features/contract";
import { Clock, Effect, Option } from "effect";
import { messageCredentialMissing } from "../agents/coder-host/agent-runtime-choice.js";
import { harnessOf } from "../agents/coder-host/native-runtime.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { createLiveSession, LIVE_INPUT } from "./live-session.js";
import { VOICE_CALL_LEASE } from "./voice-call-bounds.js";
import { VoiceCallLeases } from "./voice-call-lease.js";
import { voiceHistory, voiceInstructions } from "./voice-instructions.js";
import { vespinVoiceKey } from "./voice-key.js";

const MS_PER_SECOND = 1_000;

export interface VoiceProcedureSeams {
  resolveUserId: UserIdResolver;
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
        Effect.tapError((failed) =>
          Effect.logWarning(`The voice session failed with status ${failed.status ?? "none"}`),
        ),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const now = yield* Clock.currentTimeMillis;

      const call = yield* hostedStoreOrUnavailable(
        insertVoiceCall(db, {
          liveSessionId: created.sessionId,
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
              hostedStoreOrUnavailable(deleteVoiceCall(db, call.id)),
              Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
            ),
          ),
        );

      return { callId: call.id, sdp: created.sdp };
    }),
  });
}
