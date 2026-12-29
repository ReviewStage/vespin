import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskSections, TaskSectionWrite } from "@repo/features/task-section-wire";
import { NO_TASK_SECTIONS, SECTION_WRITE_FAILED_NOTE } from "@repo/features/task-sections-model";
import type { RepositoryPin, TaskAgentPin } from "@repo/features/task-wire";
import {
  AGENT_PIN_FAILED_NOTES,
  MARK_FAILED_NOTES,
  PIN_MOVE_FAILED_NOTE,
  type PinMove,
  TASK_MARK,
  type TaskMark,
  type TaskNames,
} from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { STATUS_TONE } from "@repo/ui";
import { useMemo } from "react";
import { askKept, firstNotKept } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useStagedSkip } from "../demo-invite.js";
import { useMutationCalls } from "../mutation-calls.js";
import { useToast } from "../toast.js";
import { pressRows, ROW_WRITE } from "../undo-stack.js";
import { selectListedTasks, useAppStateSlice } from "../use-app-state.js";
import { useTaskRowDoors } from "./task-row-doors.js";

const TASK_MARKED_NOTES = {
  [TASK_MARK.PIN]: "Task pinned",
  [TASK_MARK.UNPIN]: "Task unpinned",
} as const satisfies Record<TaskMark, string>;

const AGENT_PINNED_NOTES = {
  PIN: "Agent pinned",
  UNPIN: "Agent unpinned",
} as const;

const NO_REPOSITORY_PINS: readonly RepositoryPin[] = [];

const NO_TASK_AGENT_PINS: readonly TaskAgentPin[] = [];

const selectTaskSections = (state: AppStateSnapshot): TaskSections =>
  selectListedTasks(state).taskSections ?? NO_TASK_SECTIONS;

const selectRepositoryPins = (state: AppStateSnapshot): readonly RepositoryPin[] =>
  selectListedTasks(state).repositoryPins ?? NO_REPOSITORY_PINS;

const selectTaskAgentPins = (state: AppStateSnapshot): readonly TaskAgentPin[] =>
  selectListedTasks(state).taskAgentPins ?? NO_TASK_AGENT_PINS;

export interface PinWrites {
  onMarkTask: (taskId: string, mark: TaskMark) => Promise<boolean>;
  onPinAgent: (agentId: string, pinned: boolean) => void;
  onMovePins: (moves: readonly PinMove[]) => Promise<void> | undefined;
  onWriteSections: (writes: readonly TaskSectionWrite[]) => Promise<void> | undefined;
}

interface PinViews {
  pinnedRepositories: readonly string[];
  taskAgentPins: readonly TaskAgentPin[];
  taskSections: TaskSections;
}

export type Pins = PinWrites & PinViews;

export function useTaskSections(): TaskSections {
  return useAppStateSlice(selectTaskSections) ?? NO_TASK_SECTIONS;
}

function usePinViews(): PinViews {
  const taskSections = useTaskSections();

  const repositoryPins = useAppStateSlice(selectRepositoryPins) ?? NO_REPOSITORY_PINS;

  const taskAgentPins = useAppStateSlice(selectTaskAgentPins) ?? NO_TASK_AGENT_PINS;

  const pinnedRepositories = useMemo(
    () => repositoryPins.map((pin) => pin.repository),
    [repositoryPins],
  );

  return { pinnedRepositories, taskAgentPins, taskSections };
}

export function useSectionWrites(): PinWrites["onWriteSections"] {
  const toast = useToast();
  const skipped = useStagedSkip();
  const { mutateAsync: sendSections } = useMutationCalls(actMutation(ACT_KIND.TASKS_WRITE_SECTION));

  return (writes) => {
    const [first, ...rest] = writes;

    if (first === undefined || skipped()) return undefined;

    return askKept(sendSections({ writes: [first, ...rest] })).then((changed) => {
      if (changed.kept) return;
      toast({
        words: SECTION_WRITE_FAILED_NOTE,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.SECTION_WRITE, cause: changed.cause },
      });
    });
  };
}

export function useAgentPinWrite(): PinWrites["onPinAgent"] {
  const toast = useToast();
  const skipped = useStagedSkip();
  const agentPinDoors = useTaskRowDoors(ROW_WRITE.AGENT_PIN.kind);

  const pinAgent = (agentId: string, pinned: boolean) => {
    if (skipped()) return;

    const after = { pinned, position: null };
    const pressed = pressRows(ROW_WRITE.AGENT_PIN, agentPinDoors, [{ id: agentId, after }]);

    ROW_WRITE.AGENT_PIN.send(agentPinDoors.send, agentId, after).then((changed) => {
      if (changed.kept) {
        pressed.keep(pinned ? AGENT_PINNED_NOTES.PIN : AGENT_PINNED_NOTES.UNPIN);

        return;
      }

      toast({
        words: pinned ? AGENT_PIN_FAILED_NOTES.PIN : AGENT_PIN_FAILED_NOTES.UNPIN,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.AGENT_PIN, cause: changed.cause, about: { agentId } },
      });
    });
  };

  return pinAgent;
}

export function usePinWrites(typedNames: () => TaskNames): PinWrites {
  const toast = useToast();
  const skipped = useStagedSkip();
  const taskPinDoors = useTaskRowDoors(ROW_WRITE.TASK_PIN.kind, typedNames);
  const agentPinDoors = useTaskRowDoors(ROW_WRITE.AGENT_PIN.kind, typedNames);
  const sendTaskPin = taskPinDoors.send;
  const sendAgentPin = agentPinDoors.send;

  const writeSections = useSectionWrites();
  const pinAgent = useAgentPinWrite();

  const markTask = (taskId: string, mark: TaskMark): Promise<boolean> => {
    if (skipped()) return Promise.resolve(false);
    const pinned = mark === TASK_MARK.PIN;

    const pressed = pressRows(ROW_WRITE.TASK_PIN, taskPinDoors, [
      { id: taskId, after: { pinned, position: null } },
    ]);

    return askKept(sendTaskPin({ taskId, pinned })).then((changed) => {
      if (changed.kept) {
        pressed.keep(TASK_MARKED_NOTES[mark]);

        return true;
      }

      toast({
        words: MARK_FAILED_NOTES[mark],
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.TASK_MARK, cause: changed.cause, about: { taskId } },
      });

      return false;
    });
  };

  const movePins = (moves: readonly PinMove[]) => {
    if (moves.length === 0 || skipped()) return undefined;

    const asked = moves.map(({ agent, id, position }) =>
      agent
        ? ROW_WRITE.AGENT_PIN.send(sendAgentPin, id, { pinned: true, position })
        : askKept(sendTaskPin({ taskId: id, pinned: true, position })),
    );

    return Promise.all(asked).then((answers) => {
      if (answers.every((answer) => answer.kept)) return;
      toast({
        words: PIN_MOVE_FAILED_NOTE,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.PIN_MOVE, cause: firstNotKept(answers)?.cause },
      });
    });
  };

  return {
    onMarkTask: markTask,
    onPinAgent: pinAgent,
    onMovePins: movePins,
    onWriteSections: writeSections,
  };
}

export function usePins(typedNames: () => TaskNames): Pins {
  return { ...usePinViews(), ...usePinWrites(typedNames) };
}
