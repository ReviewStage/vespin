import { readAgent } from "@repo/database/models/agent-store";
import {
  claimedStallEscalation,
  claimedStallNudge,
  QUIET_TASK_WINDOW,
  type QuietTask,
  quietTaskEscalationDue,
  quietTaskNudgeDue,
  quietTaskNudgeKey,
  quietTaskOf,
  quietTasks,
  quietTaskWindow,
  type UnansweredStall,
  unansweredStallOf,
  unansweredStalls,
} from "@repo/database/models/task-stalls";
import { readTaskHeader } from "@repo/database/models/task-store";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { agentName } from "@repo/features/model-label";
import { Clock, Duration, Effect, Option } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import { type LateCatches, lateAmong } from "../maintenance/late-catch.js";

const QUIET_TASK = {
  ...QUIET_TASK_WINDOW,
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

const MINUTE_MS = Duration.toMillis(Duration.minutes(1));

const HOUR_MS = Duration.toMillis(Duration.hours(1));

function quietForWords(ms: number): string {
  if (ms < HOUR_MS) return `${Math.round(ms / MINUTE_MS)} min`;
  const hours = Math.round(ms / HOUR_MS);

  return hours === 1 ? "an hour" : `${hours} hours`;
}

function nudgeText(quiet: QuietTask): string {
  const moves = quiet.ownerIsManager
    ? "Push it forward, hand it on, mark it Done, or say what it's waiting on."
    : "Push it forward, mark it Done, or say what it's waiting on.";

  return [
    `${quiet.taskName} has been quiet for ${quietForWords(quietTaskWindow(quiet.nudges))}. Its agent isn't running and nothing's waiting on anyone. ${moves}`,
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
      clientKey: quietTaskNudgeKey(quiet.taskId, at),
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

const quietTaskChecked = (taskId: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const quiet = yield* quietTaskOf(taskId);

    if (Option.isSome(quiet)) {
      const due = quietTaskNudgeDue(quiet.value);

      if (due > now) return dueCheckMoved(due);
      yield* nudged(quiet.value, new Date(now));

      const recheck = Math.min(
        Duration.toMillis(QUIET_TASK.UNANSWERED_FOR),
        quietTaskWindow(quiet.value.nudges + 1),
      );

      return dueCheckMoved(now + recheck);
    }

    const stall = yield* unansweredStallOf(taskId);

    if (Option.isNone(stall)) return DUE_CHECK_SETTLED;
    const due = quietTaskEscalationDue(stall.value);

    if (due > now) return dueCheckMoved(due);
    yield* escalated(stall.value, new Date(now));

    return DUE_CHECK_ACTED;
  }).pipe(Effect.annotateLogs({ taskId }));

const overdueQuietTasks = (now: number, graceMs: number, limit: number) =>
  Effect.gen(function* () {
    const quietBefore = new Date(now - graceMs - Duration.toMillis(QUIET_TASK.QUIET_FOR));
    const quiet = yield* quietTasks(new Date(now - graceMs), limit);

    const unanswered = yield* unansweredStalls(
      new Date(now - graceMs - Duration.toMillis(QUIET_TASK.UNANSWERED_FOR)),
      quietBefore,
      limit,
    );

    return [
      ...quiet.map((each) => ({ id: each.taskId, dueAt: quietTaskNudgeDue(each) })),
      ...unanswered.map((each) => ({ id: each.taskId, dueAt: quietTaskEscalationDue(each) })),
    ]
      .toSorted((one, other) => one.dueAt - other.dueAt)
      .slice(0, limit);
  });

export const quietTaskDueCheck: DueCheckHandler = {
  handle: quietTaskChecked,
  overdue: overdueQuietTasks,
};

export const nudgeQuietTasks = /* @__PURE__ */ Effect.fn("web/nudgeQuietTasks")(function* (
  now: number,
  late: LateCatches,
) {
  const at = new Date(now);
  const quietBefore = new Date(now - Duration.toMillis(QUIET_TASK.QUIET_FOR));
  const read = yield* Clock.currentTimeMillis;

  const quiet = yield* quietTasks(at, QUIET_TASK.EACH_SWEEP);

  const unanswered = yield* unansweredStalls(
    new Date(now - Duration.toMillis(QUIET_TASK.UNANSWERED_FOR)),
    quietBefore,
    QUIET_TASK.EACH_SWEEP,
  );

  const nudges = yield* Effect.forEach(quiet, (each) =>
    Effect.map(nudged(each, at), (told) => ({ told, dueAt: quietTaskNudgeDue(each) })),
  );

  const escalations = yield* Effect.forEach(unanswered, (each) =>
    Effect.map(escalated(each, at), (told) => ({ told, dueAt: quietTaskEscalationDue(each) })),
  );

  const acted = [...nudges, ...escalations].filter((each) => each.told);
  late.add(
    lateAmong(
      acted.map((each) => each.dueAt),
      read,
    ),
  );

  return acted.length;
});
