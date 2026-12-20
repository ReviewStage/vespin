import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { taskAgentsWorking } from "@repo/features/task-agents-model";
import {
  isTaskSettled,
  type TaskManagerRef,
  type TaskStanding,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  type StatusChange,
  type StopAgentsWords,
  settleChanges,
  settledNamedNote,
  settledNote,
  settleFailedNote,
  settleStopWords,
  type TaskNames,
} from "@repo/features/tasks-model";
import { managerEligible } from "@repo/features/workspace-managers-model";
import { CONFIRM_LOSS, ConfirmDialog, STATUS_TONE, useConfirmDialog } from "@repo/ui";
import type { ConfirmAct } from "@repo/ui/confirm-state";

import { useState } from "react";
import { askKept, firstNotKept, KEPT, type Kept, notKept } from "../act.js";
import { useInDemo, useStagedSkip } from "../demo-invite.js";
import { TaskStatusGlyph } from "../entities/entity-glyph.js";
import { confirmFailure } from "../failure-report.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { useToast } from "../toast.js";
import { toastChip } from "../toast-chip.js";
import { heldTask, pressRows, ROW_WRITE, type TaskRows } from "../undo-stack.js";
import { demoKeeps } from "./demo-choices.js";
import { useTaskRowDoors } from "./task-row-doors.js";

const PRIORITY_CHANGED_NOTE = "Priority changed";

const ASSIGNEE_CHANGED_NOTES = {
  ASSIGNED: "Task assigned",
  UNASSIGNED: "Task unassigned",
} as const;

const MANAGER_CHANGED_NOTES = {
  SET: "Manager set",
  CLEARED: "Manager removed",
} as const;

function standingNote(standing: TaskStanding): string {
  if (standing.status !== undefined) return settledNote(standing.status, 1, 0);

  if (standing.managerAgentId !== undefined) {
    return standing.managerAgentId === null
      ? MANAGER_CHANGED_NOTES.CLEARED
      : MANAGER_CHANGED_NOTES.SET;
  }

  if (standing.assigneeId === undefined) return PRIORITY_CHANGED_NOTE;

  return standing.assigneeId === null
    ? ASSIGNEE_CHANGED_NOTES.UNASSIGNED
    : ASSIGNEE_CHANGED_NOTES.ASSIGNED;
}

const NO_WORDS: StopAgentsWords = { title: "", body: "", verb: "" };

const RUNNING = {
  STOPPING: "Stopping agents",
  CHANGING_MANAGER: "Changing Manager",
} as const;

function archivedManagerWords(name: string | undefined): StopAgentsWords {
  return {
    title: "Change an archived Manager?",
    body: `${name ?? "Its Manager"} is archived, so the task can't be put back under it.`,
    verb: "Change Manager",
  };
}

export const STANDING_WITHDRAWN = "standing-withdrawn";

interface HeldAsk {
  readonly words: StopAgentsWords;
  readonly bodyMasked: boolean;
  readonly running: string;
  readonly surface: typeof FAILURE_SURFACE.TASK_SETTLE | typeof FAILURE_SURFACE.TASK_STANDING;
  readonly run: () => Promise<Kept>;
  readonly onWithdrawn?: (() => void) | undefined;
}

function standingTasksOf(rows: TaskRows, taskIds: readonly string[]): readonly TaskSummary[] {
  const { activeTaskId } = rows;
  const held = activeTaskId === undefined ? undefined : heldTask(rows, activeTaskId);

  return taskIds.flatMap((taskId): readonly TaskSummary[] => {
    const task = rows.listed(taskId);

    if (task !== undefined) return [task];

    return held?.id === taskId ? [held] : [];
  });
}

interface StandingNames {
  readonly assigneeName?: string | undefined;
  readonly manager?: TaskManagerRef | undefined;
}

export interface StandingWrites {
  onSetTaskStanding: (
    taskId: string,
    standing: TaskStanding,
    names?: StandingNames,
  ) => Promise<Kept>;
  onSettleTasks: (taskIds: readonly string[], status: TaskStatus) => void;
  dialog: React.JSX.Element;
}

export function useStandingWrites(typedNames: () => TaskNames): StandingWrites {
  const toast = useToast();
  const staged = useStagedSkip();
  const demo = useInDemo();
  const skipped = (standing: TaskStanding) => !(demo && demoKeeps(standing)) && staged();
  const standingDoors = useTaskRowDoors(ROW_WRITE.TASK_STANDING.kind, typedNames);
  const sendStandingRow = standingDoors.send;
  const collections = useTaskListCollections();

  const managerRestorable = (taskId: string): boolean => {
    const task = standingTasksOf(standingDoors.rows(), [taskId])[0];
    const managerId = task?.manager?.agentId;

    if (task === undefined || managerId === undefined) return true;
    const manager = collections.agents.get(managerId);

    return manager !== undefined && managerEligible(manager, task.workspaceId);
  };

  const sendStanding = (
    taskId: string,
    standing: TaskStanding,
    names?: StandingNames,
    stopAgents?: true,
  ): Promise<Kept> => {
    const assigneeName = names?.assigneeName;
    const named = standing.assigneeId && assigneeName !== undefined ? { assigneeName } : undefined;
    const manager = names?.manager;

    const managed =
      standing.managerAgentId && manager?.agentId === standing.managerAgentId
        ? { manager }
        : undefined;

    const stopping = stopAgents === undefined ? undefined : { stopAgents };

    return askKept(sendStandingRow({ taskId, ...standing, ...named, ...managed, ...stopping }));
  };

  const sendStatuses = (changes: readonly StatusChange[], stopAgents?: true) => {
    const answers = changes.map(({ taskId, status }) =>
      sendStanding(taskId, { status }, undefined, stopAgents),
    );

    return Promise.all(answers).then((changed) => {
      const landed = changes.flatMap(({ taskId }, index) =>
        changed[index]?.kept === true ? [taskId] : [],
      );

      return {
        landed,
        refused: changes.length - landed.length,
        cause: firstNotKept(changed)?.cause,
      };
    });
  };

  const settled = (asked: readonly StatusChange[], status: TaskStatus, stopAgents?: true) => {
    const pressed = pressRows(
      ROW_WRITE.TASK_STANDING,
      standingDoors,
      asked.map((change) => ({ id: change.taskId, after: { status: change.status } })),
    );

    sendStatuses(asked, stopAgents).then(({ landed, refused, cause }) => {
      if (landed.length === 0) {
        toast({
          replayUnmasked: true,
          words: settleFailedNote(status, refused),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.TASK_SETTLE, cause },
        });

        return;
      }

      const words = settledNote(status, landed.length, refused);
      const said = pressed.keep(words, (taskId) => landed.includes(taskId));
      const [one, ...more] = standingTasksOf(standingDoors.rows(), landed);
      const glyph = () => <TaskStatusGlyph status={status} />;

      if (said === undefined) return;

      if (one === undefined || more.length > 0 || refused > 0) {
        toast({ ...said, glyph });

        return;
      }

      const named = settledNamedNote(status);
      toast({
        ...said,
        glyph,
        words: named.before,
        chip: toastChip(ENTITY_KIND.PLAN, one.name),
        afterChip: named.after,
      });
    });
  };

  const [held, setHeld] = useState<HeldAsk>();
  const [sending, setSending] = useState(false);

  const act: ConfirmAct = {
    run: () => {
      if (held === undefined) return Promise.resolve();
      setSending(true);

      return held.run().then((kept) => {
        setSending(false);

        if (!kept.kept) setHeld(undefined);
      });
    },
    busy: sending,
    refused: undefined,
    reset: () => undefined,
  };

  const question = useConfirmDialog(
    { subject: held !== undefined, surfaceOpen: true },
    act,
    confirmFailure(held?.surface ?? FAILURE_SURFACE.TASK_SETTLE),
  );

  const confirm = {
    ...question,
    keep: () => {
      question.keep();
      held?.onWithdrawn?.();
    },
  };

  const askedFirst = (tasks: readonly TaskSummary[], asked: readonly StatusChange[]) => {
    const status = asked[0]?.status;

    if (!isTaskSettled(status)) return false;
    const rows = standingDoors.rows();
    const changed = tasks.filter((task) => asked.some((change) => change.taskId === task.id));

    const working = changed.reduce(
      (count, task) => count + taskAgentsWorking(rows.agents(), task),
      0,
    );

    if (working === 0) return false;
    setHeld({
      words: settleStopWords(status, working),
      bodyMasked: false,
      running: RUNNING.STOPPING,
      surface: FAILURE_SURFACE.TASK_SETTLE,
      run: () => {
        settled(asked, status, true);

        return Promise.resolve(KEPT);
      },
    });
    confirm.ask();

    return true;
  };

  const settleTasks = (taskIds: readonly string[], status: TaskStatus) => {
    if (skipped({ status })) return;
    const tasks = standingTasksOf(standingDoors.rows(), taskIds);
    const asked = settleChanges(tasks, status);

    if (asked.length === 0 || askedFirst(tasks, asked)) return;
    settled(asked, status);
  };

  const setTaskStanding = (
    taskId: string,
    standing: TaskStanding,
    names?: StandingNames,
  ): Promise<Kept> => {
    if (skipped(standing)) {
      return Promise.resolve(notKept(demo ? STANDING_WITHDRAWN : FAILURE_CONDITION.NOT_KEPT));
    }

    if (standing.status !== undefined) {
      const tasks = standingTasksOf(standingDoors.rows(), [taskId]);

      if (askedFirst(tasks, settleChanges(tasks, standing.status))) return Promise.resolve(KEPT);
    }

    const { assigneeId, managerAgentId, ...rest } = standing;

    if (managerAgentId !== undefined && !managerRestorable(taskId)) {
      const was = standingTasksOf(standingDoors.rows(), [taskId])[0]?.manager?.name;

      return new Promise<Kept>((answer) => {
        setHeld({
          words: archivedManagerWords(was),
          bodyMasked: true,
          running: RUNNING.CHANGING_MANAGER,
          surface: FAILURE_SURFACE.TASK_STANDING,
          run: () =>
            sendStanding(taskId, standing, names).then((kept) => {
              answer(kept);

              return kept;
            }),
          onWithdrawn: () => answer(notKept(STANDING_WITHDRAWN)),
        });
        question.ask();
      });
    }

    const assignee =
      assigneeId === undefined
        ? undefined
        : {
            assignee:
              assigneeId === null ? null : { userId: assigneeId, name: names?.assigneeName ?? "" },
          };

    const manager =
      managerAgentId === undefined
        ? undefined
        : managerAgentId === null
          ? { manager: null }
          : names?.manager?.agentId === managerAgentId
            ? { manager: names.manager }
            : undefined;

    const pressed = pressRows(ROW_WRITE.TASK_STANDING, standingDoors, [
      { id: taskId, after: { ...rest, ...assignee, ...manager } },
    ]);

    return sendStanding(taskId, standing, names).then((kept) => {
      if (kept.kept) pressed.keep(standingNote(standing));

      return kept;
    });
  };

  return {
    onSetTaskStanding: setTaskStanding,
    onSettleTasks: settleTasks,
    dialog: (
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          ...(held?.words ?? NO_WORDS),
          running: held?.running ?? RUNNING.STOPPING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
          bodyReplayMasked: held?.bodyMasked === true,
        }}
      />
    ),
  };
}
