import { readAgent } from "@repo/database/models/agent-store";
import {
  claimedStallEscalation,
  claimedStallNudge,
  type QuietTask,
  quietTasks,
  type UnansweredStall,
  unansweredStalls,
} from "@repo/database/models/task-stalls";
import { readTaskHeader } from "@repo/database/models/task-store";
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

const UNNAMED_OWNER = "its agent";

interface QuietTaskMessage {
  readonly userId: string;
  readonly agentId: string;
  readonly taskId: string;
  readonly text: string;
  readonly clientKey: string;
}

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
    `Owner: ${ownerName}${stall.nudgedAgentId === null ? "" : ` (agent ${stall.nudgedAgentId})`}`,
    `Nudged at: ${stall.nudgedAt.toISOString()}`,
  ].join("\n");
}

const told = (message: QuietTaskMessage) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(message.userId, message.agentId);
    const reachable = yield* readTaskHeader(message.userId, message.taskId);

    if (Option.isNone(agent) || Option.isNone(reachable)) return false;

    return yield* steerAgent(
      yield* routedSessions(message.userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      message.userId,
      agent.value,
      {
        text: message.text,
        clientKey: message.clientKey,
        sender: { kind: MESSAGE_SENDER.APP },
        metadata: APP_LINE_METADATA,
        serverWords: "",
        mentionWords: "",
      },
    ).pipe(
      Effect.as(true),
      Effect.catch((refusal) =>
        Effect.as(Effect.logWarning(`a quiet task's message was refused: ${refusal.error}`), false),
      ),
    );
  }).pipe(Effect.annotateLogs({ taskId: message.taskId, agentId: message.agentId }));

const nudged = (quiet: QuietTask, at: Date) =>
  Effect.gen(function* () {
    if (!(yield* claimedStallNudge(quiet, at))) return false;

    return yield* told({
      userId: quiet.ownerUserId,
      agentId: quiet.ownerAgentId,
      taskId: quiet.taskId,
      text: nudgeText(quiet),
      clientKey: `quiet-task-nudge:${quiet.taskId}:${at.getTime()}`,
    });
  });

const nudgedOwnerName = (stall: UnansweredStall, userId: string) =>
  stall.nudgedAgentId === null
    ? Effect.succeed(UNNAMED_OWNER)
    : Effect.map(readAgent(userId, stall.nudgedAgentId), (owner) =>
        Option.match(owner, { onNone: () => UNNAMED_OWNER, onSome: agentName }),
      );

const escalated = (stall: UnansweredStall, at: Date) =>
  Effect.gen(function* () {
    if (!(yield* claimedStallEscalation(stall, at))) return false;
    const ownerName = yield* nudgedOwnerName(stall, stall.chiefOfStaffUserId);

    return yield* told({
      userId: stall.chiefOfStaffUserId,
      agentId: stall.chiefOfStaffId,
      taskId: stall.taskId,
      text: escalationText(stall, ownerName),
      clientKey: `quiet-task-escalation:${stall.taskId}:${stall.nudgedAt.getTime()}`,
    });
  });

export const nudgeQuietTasks = /* @__PURE__ */ Effect.fn("web/nudgeQuietTasks")(function* (
  now: number,
) {
  const at = new Date(now);
  const quietBefore = new Date(now - Duration.toMillis(QUIET_TASK.QUIET_FOR));

  const quiet = yield* quietTasks(quietBefore, QUIET_TASK.EACH_SWEEP);

  const unanswered = yield* unansweredStalls(
    new Date(now - Duration.toMillis(QUIET_TASK.UNANSWERED_FOR)),
    quietBefore,
    QUIET_TASK.EACH_SWEEP,
  );

  const nudges = yield* Effect.forEach(quiet, (each) => nudged(each, at));
  const escalations = yield* Effect.forEach(unanswered, (each) => escalated(each, at));

  return [...nudges, ...escalations].filter(Boolean).length;
});
