/**
 * use-standing-writes.tsx -- where a task stands, its status, priority, assignee, or Manager, as each surface setting it sends it itself.
 *
 * A change of where a task stands is drawn by main the moment it is asked
 * (`@repo/host`'s `task-list-collections.ts`), so the view already carries
 * it, and put back by main where the service refused. A change the service
 * kept is ⌘Z's to take back (`undo-stack.ts`). A fixture's tasks are read
 * from nowhere, so nothing keeps where they stand. Setting a task whose
 * agents are running at Done or Canceled asks first, in red, since it stops
 * them and the work they are in the middle of; confirmed, it is sent as a
 * settle that stops them, and the surface draws the question beside it.
 * Moving a task off a Manager archived since asks first too, in red, since
 * the service refuses to put it back under that Manager, so it takes no Undo.
 */

import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { agentStillWriting, agentsOfTask } from "@repo/features/task-agents-model";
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
import { isManager } from "@repo/features/workspace-managers-model";
import { CONFIRM_LOSS, ConfirmDialog, STATUS_TONE, useConfirmDialog } from "@repo/ui";
import type { ConfirmAct } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { askKept, firstNotKept, KEPT, type Kept, notKept } from "../act.js";
import { TaskStatusGlyph } from "../entities/entity-glyph.js";
import { confirmFailure } from "../failure-report.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { useToast } from "../toast.js";
import { toastChip } from "../toast-chip.js";
import { heldTask, pressRows, ROW_WRITE, type TaskRows } from "../undo-stack.js";
import { appStateQuery, selectFixtureStaged } from "../use-app-state.js";
import { useTaskRowDoors } from "./task-row-doors.js";

/** What ⌘Z's toast calls a change of a task's priority it takes back or puts back. */
const PRIORITY_CHANGED_NOTE = "Priority changed";

/** What ⌘Z's toast calls a change of who a task is assigned to, by whether it names anyone. */
const ASSIGNEE_CHANGED_NOTES = {
  ASSIGNED: "Task assigned",
  UNASSIGNED: "Task unassigned",
} as const;

/** What ⌘Z's toast calls a change of the Manager a task is under, by whether it names one. */
const MANAGER_CHANGED_NOTES = {
  SET: "Manager set",
  CLEARED: "Manager removed",
} as const;

/** What ⌘Z's toast calls a change of where one task stands, by what it changed. */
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

/** What a question asks before it is asked, which no reader sees. */
const NO_WORDS: StopAgentsWords = { title: "", body: "", verb: "" };

/** What the act's button says while the stop goes out, or the Manager's change. */
const RUNNING = {
  STOPPING: "Stopping agents",
  CHANGING_MANAGER: "Changing Manager",
} as const;

/** What moving a task off a Manager archived since asks, naming that Manager. */
function archivedManagerWords(name: string | undefined): StopAgentsWords {
  return {
    title: "Change an archived Manager?",
    body: `${name ?? "Its Manager"} is archived, so the task can't be put back under it.`,
    verb: "Change Manager",
  };
}

/** What a Manager's change refused in its question says there. */
const MANAGER_UNCHANGED_LINE = "The Manager could not be changed. Try again.";

/**
 * What a change that asked first answers where its question settled it
 * unkept: withdrawn, or refused and said in the question, so its caller puts
 * back what it moved with it and says nothing more (`useStandingDoor`).
 */
export const STANDING_SETTLED_IN_QUESTION = "standing-settled-in-question";

/** A change held for its question: what it asks, whether its words name someone, what its button says while it goes out, where a refusal is filed, what it sends once confirmed, answering whether the service kept it, and who hears it withdrawn. */
interface HeldAsk {
  readonly words: StopAgentsWords;
  readonly bodyMasked: boolean;
  readonly running: string;
  readonly surface: typeof FAILURE_SURFACE.TASK_SETTLE | typeof FAILURE_SURFACE.TASK_STANDING;
  readonly run: () => Promise<Kept>;
  readonly onWithdrawn?: (() => void) | undefined;
}

/** The tasks as the list holds them, or the open document where the list does not hold one yet. */
function standingTasksOf(rows: TaskRows, taskIds: readonly string[]): readonly TaskSummary[] {
  const { activeTaskId } = rows;
  const held = activeTaskId === undefined ? undefined : heldTask(rows, activeTaskId);

  return taskIds.flatMap((taskId): readonly TaskSummary[] => {
    const task = rows.listed(taskId);

    if (task !== undefined) return [task];

    return held?.id === taskId ? [held] : [];
  });
}

/** How many of the task's agents are starting or running, read off the agents the list follows, else its count of them. */
function workingAgents(rows: TaskRows, task: TaskSummary): number {
  const listed = rows.agents();

  return listed === undefined
    ? (task.agents?.working ?? 0)
    : agentsOfTask(listed, task.id).filter((agent) => agentStillWriting(agent.status)).length;
}

/** What the window knows a standing's people by, which main draws them by until the list carries them: the member assigned's name, and the Manager picked. */
interface StandingNames {
  readonly assigneeName?: string | undefined;
  readonly manager?: TaskManagerRef | undefined;
}

/** The standing writes a surface sends. */
export interface StandingWrites {
  /** Sets where a task stands, how much it matters, who it is assigned to, or the Manager it is under, drawn at once by the names the caller knows them by; answers whether the service kept it, with what refused it where it did not. */
  onSetTaskStanding: (
    taskId: string,
    standing: TaskStanding,
    names?: StandingNames,
  ) => Promise<Kept>;
  /**
   * Sets one task or several at a status, as Mark done, Cancel task, a
   * group's Mark tasks done, and the Tasks page's selection ask: each drawn
   * there at once, and one toast for them all once the service answered,
   * naming how many it refused, whose Undo puts back the status each stood
   * at. A task already there is left as it stands.
   */
  onSettleTasks: (taskIds: readonly string[], status: TaskStatus) => void;
  /** The question Done or Canceled asks while a task's agents run, which the surface draws beside what it sets. */
  dialog: React.JSX.Element;
}

/**
 * The standing writes, each ⌘Z's to take back once kept, their rows read
 * off the task list as it stands at the call, each name drawn as
 * `typedNames` answers it (`task-row-doors.ts`), and the open document as the
 * host holds it for the window.
 */
export function useStandingWrites(typedNames: () => TaskNames): StandingWrites {
  const toast = useToast();
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const standingDoors = useTaskRowDoors(ROW_WRITE.TASK_STANDING.kind, typedNames);
  const sendStandingRow = standingDoors.send;
  const collections = useTaskListCollections();

  // Whether the Manager a task is under now could be put back by Undo: none, or a Manager the list holds unarchived.
  const managerRestorable = (taskId: string): boolean => {
    const managerId = standingTasksOf(standingDoors.rows(), [taskId])[0]?.manager?.agentId;

    if (managerId === undefined) return true;
    const manager = collections.agents.get(managerId);

    return manager !== undefined && isManager(manager) && manager.archivedAt === undefined;
  };

  // A change of where a task stands, its status, priority, or assignee, is
  // sent, which main draws at once and puts back where the service refused
  // it. Answers whether the service kept it, with what refused it where it did not.
  const sendStanding = (
    taskId: string,
    standing: TaskStanding,
    names?: StandingNames,
    stopAgents?: true,
  ): Promise<Kept> => {
    // Note that the name the reader knows a member or a Manager by goes with them, so main draws them by it until the list carries them.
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

  // Each status change is sent as one standing, stopping the tasks' agents
  // where the reader confirmed it. Answers which tasks the service kept, how
  // many it refused, and what refused the first of them.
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

  // Tasks set at a status by one press answer with one toast rather than
  // one each, and are one entry for ⌘Z, whose Undo the toast runs: it puts
  // back the status of every task the service kept that still stands where
  // the press left it (`undo-stack.ts`). The open task stays open, since a
  // task done or canceled is still read and worked on.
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

      // Note that one task set, with none refused, is named as a pill in the toast's sentence ("Marked [task] done").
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

  // A settle confirmed is sent as one that stops the tasks' agents, and a change off an archived Manager as asked; the question stands while the surface does.
  const [held, setHeld] = useState<HeldAsk>();
  // Note that the question waits on what it sends, so a refusal is said in it rather than under a check.
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<ActionResult | undefined>(undefined);

  const act: ConfirmAct = {
    run: () => {
      if (held === undefined) return Promise.resolve();
      setSending(true);
      setRefused(undefined);

      return held.run().then((kept) => {
        setSending(false);

        if (!kept.kept) {
          setRefused({ status: ACTION_RESULT_STATUS.REJECTED, reason: MANAGER_UNCHANGED_LINE });
        }
      });
    },
    busy: sending,
    refused,
    reset: () => setRefused(undefined),
  };

  const question = useConfirmDialog(
    { subject: held !== undefined, surfaceOpen: true },
    act,
    confirmFailure(held?.surface ?? FAILURE_SURFACE.TASK_SETTLE),
  );

  // Note that a question withdrawn, by Cancel, Escape, or a press outside it, tells the change that asked it, so it puts back what it moved with it.
  const confirm = {
    ...question,
    keep: () => {
      question.keep();
      held?.onWithdrawn?.();
    },
  };

  // Done or Canceled asks first where an agent of a task it changes is running.
  // Answers whether it asked, which leaves the change to the answer.
  const askedFirst = (tasks: readonly TaskSummary[], asked: readonly StatusChange[]) => {
    const status = asked[0]?.status;

    if (!isTaskSettled(status)) return false;
    const rows = standingDoors.rows();
    const changed = tasks.filter((task) => asked.some((change) => change.taskId === task.id));

    const working = changed.reduce((count, task) => count + workingAgents(rows, task), 0);

    if (working === 0) return false;
    setHeld({
      words: settleStopWords(status, working),
      bodyMasked: false,
      running: RUNNING.STOPPING,
      surface: FAILURE_SURFACE.TASK_SETTLE,
      // Note that a settle says how it went in a toast of its own, so its question is done once it is sent.
      run: () => {
        settled(asked, status, true);

        return Promise.resolve(KEPT);
      },
    });
    confirm.ask();

    return true;
  };

  const settleTasks = (taskIds: readonly string[], status: TaskStatus) => {
    if (fixture) return;
    const tasks = standingTasksOf(standingDoors.rows(), taskIds);
    const asked = settleChanges(tasks, status);

    if (asked.length === 0 || askedFirst(tasks, asked)) return;
    settled(asked, status);
  };

  // A fixture's tasks are read from nowhere, so nothing keeps where they
  // stand. A change the service kept is ⌘Z's to take back.
  const setTaskStanding = (
    taskId: string,
    standing: TaskStanding,
    names?: StandingNames,
  ): Promise<Kept> => {
    if (fixture) return Promise.resolve(notKept(FAILURE_CONDITION.NOT_KEPT));

    // Note that a change that asks first answers as kept, because nothing went out the service could refuse; once confirmed it toasts as a settle.
    if (standing.status !== undefined) {
      const tasks = standingTasksOf(standingDoors.rows(), [taskId]);

      if (askedFirst(tasks, settleChanges(tasks, standing.status))) return Promise.resolve(KEPT);
    }

    const { assigneeId, managerAgentId, ...rest } = standing;

    // Note that a change from a Manager no longer offered, as one archived since, asks first and takes no Undo, since the service refuses to put a task back under it.
    if (managerAgentId !== undefined && !managerRestorable(taskId)) {
      const was = standingTasksOf(standingDoors.rows(), [taskId])[0]?.manager?.name;

      // Note that the change answers once, as soon as its question settles it: kept once confirmed and kept, else settled in the question, withdrawn or refused there, the refusal said in the question, which stays for Retry.
      return new Promise<Kept>((answer) => {
        const unkept = notKept(STANDING_SETTLED_IN_QUESTION);

        setHeld({
          words: archivedManagerWords(was),
          bodyMasked: true,
          running: RUNNING.CHANGING_MANAGER,
          surface: FAILURE_SURFACE.TASK_STANDING,
          run: () =>
            sendStanding(taskId, standing, names).then((kept) => {
              answer(kept.kept ? KEPT : unkept);

              return kept;
            }),
          onWithdrawn: () => answer(unkept),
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

    // Note that a Manager the caller could not name is left out of what ⌘Z puts back, since its row could not draw it.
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
          // Note that the archived Manager's question names it, a member's words, so its body stays masked in a recording.
          bodyReplayMasked: held?.bodyMasked === true,
        }}
      />
    ),
  };
}
