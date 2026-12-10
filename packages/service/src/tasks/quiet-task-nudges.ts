import { readAgent } from "@repo/database/models/agent-store";
import {
  type QuietTask,
  quietTasks,
  recordStallEscalation,
  recordStallNudge,
  type UnansweredStall,
  unansweredStalls,
} from "@repo/database/models/task-stalls";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { agentName } from "@repo/features/model-label";
import { Duration, Effect, Option } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";

const QUIET_TASK = {
  QUIET_FOR: Duration.minutes(30),
  UNANSWERED_FOR: Duration.hours(4),
  EACH_SWEEP: 20,
} as const;

function nudgeText(quiet: QuietTask): string {
  const moves = quiet.ownerIsManager
    ? "Push it forward, hand it on, mark it Done, or say what it's waiting on."
    : "Push it forward, mark it Done, or say what it's waiting on.";

  return [
    `${quiet.taskName} has been quiet for 30 min. Its agent isn't running and nothing's waiting on anyone. ${moves}`,
    `Task id: ${quiet.taskId}`,
  ].join("\n\n");
}

function escalationText(stall: UnansweredStall, ownerName: string): string {
  return [
    `${stall.taskName} is still quiet 4 hours after its owner was nudged. Its agent isn't running and nothing's waiting on anyone.`,
    `Task id: ${stall.taskId}`,
    `Owner: ${ownerName} (agent ${stall.ownerAgentId})`,
    `Nudged at: ${stall.nudgedAt.toISOString()}`,
  ].join("\n");
}

const tellAgent = (userId: string, agentId: string, text: string, clientKey: string) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return false;

    return yield* steerAgent(
      yield* routedSessions(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      { text, clientKey, sender: { kind: MESSAGE_SENDER.APP }, metadata: APP_LINE_METADATA },
    ).pipe(
      Effect.as(true),
      Effect.catch((refusal) =>
        Effect.as(Effect.logWarning(`a quiet task's message was refused: ${refusal.error}`), false),
      ),
    );
  });

const nudged = (quiet: QuietTask, now: Date) =>
  tellAgent(
    quiet.ownerUserId,
    quiet.ownerAgentId,
    nudgeText(quiet),
    `quiet-task-nudge:${quiet.taskId}:${quiet.quietSince.getTime()}`,
  ).pipe(
    Effect.tap((told) => (told ? recordStallNudge(quiet.taskId, now) : Effect.void)),
    Effect.annotateLogs({ taskId: quiet.taskId, agentId: quiet.ownerAgentId }),
  );

const escalated = (stall: UnansweredStall, now: Date) =>
  Effect.gen(function* () {
    const owner = yield* readAgent(stall.ownerUserId, stall.ownerAgentId);
    const ownerName = Option.match(owner, { onNone: () => "its agent", onSome: agentName });

    return yield* tellAgent(
      stall.chiefOfStaffUserId,
      stall.chiefOfStaffId,
      escalationText(stall, ownerName),
      `quiet-task-escalation:${stall.taskId}:${stall.nudgedAt.getTime()}`,
    );
  }).pipe(
    Effect.tap((told) => (told ? recordStallEscalation(stall.taskId, now) : Effect.void)),
    Effect.annotateLogs({ taskId: stall.taskId, agentId: stall.chiefOfStaffId }),
  );

export const nudgeQuietTasks = /* @__PURE__ */ Effect.fn("web/nudgeQuietTasks")(function* (
  now: number,
) {
  const at = new Date(now);

  const quiet = yield* quietTasks(
    new Date(now - Duration.toMillis(QUIET_TASK.QUIET_FOR)),
    QUIET_TASK.EACH_SWEEP,
  );

  const unanswered = yield* unansweredStalls(
    new Date(now - Duration.toMillis(QUIET_TASK.UNANSWERED_FOR)),
    QUIET_TASK.EACH_SWEEP,
  );

  const nudges = yield* Effect.forEach(quiet, (each) => nudged(each, at));
  const escalations = yield* Effect.forEach(unanswered, (each) => escalated(each, at));

  return [...nudges, ...escalations].filter(Boolean).length;
});
