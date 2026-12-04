import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskSections, TaskSectionWrite } from "@repo/features/task-section-wire";
import { applySectionWrite } from "@repo/features/task-section-writes";
import { NO_TASK_SECTIONS, SECTION_WRITE_FAILED_NOTE } from "@repo/features/task-sections-model";
import type { RepositoryPin, TaskAgentPin } from "@repo/features/task-wire";
import {
  AGENT_PIN_FAILED_NOTES,
  MARK_FAILED_NOTES,
  PIN_MOVE_FAILED_NOTE,
  type PinMove,
  REPOSITORY_PIN_FAILED_NOTES,
  TASK_MARK,
  type TaskMark,
  type TaskNames,
} from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { STATUS_TONE } from "@repo/ui";
import { createTransaction } from "@tanstack/react-db";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { askKept, firstNotKept, KEPT, type Kept, notKept } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useMutationCalls } from "../mutation-calls.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { useToast } from "../toast.js";
import { pressRows, ROW_WRITE } from "../undo-stack.js";
import {
  appStateIn,
  appStateQuery,
  drawAhead,
  selectFixtureStaged,
  selectListedTasks,
} from "../use-app-state.js";
import { useTaskRowDoors } from "./task-row-doors.js";

const TASK_MARKED_NOTES = {
  [TASK_MARK.PIN]: "Task pinned",
  [TASK_MARK.UNPIN]: "Task unpinned",
} as const satisfies Record<TaskMark, string>;

const AGENT_PINNED_NOTES = {
  PIN: "Agent pinned",
  UNPIN: "Agent unpinned",
} as const;

const AGENT_PIN_ASKED = {
  CHANGED: "changed",
  UNASKED: "unasked",
} as const;

type AgentPinAsked =
  | (typeof AGENT_PIN_ASKED)[keyof typeof AGENT_PIN_ASKED]
  | { readonly refused: unknown };

const NO_REPOSITORY_PINS: readonly RepositoryPin[] = [];

const NO_TASK_AGENT_PINS: readonly TaskAgentPin[] = [];

const agentPinFlights = new WeakMap<QueryClient, Map<string, Promise<unknown>>>();

function flightsOf(client: QueryClient): Map<string, Promise<unknown>> {
  const held = agentPinFlights.get(client);

  if (held !== undefined) return held;
  const flights = new Map<string, Promise<unknown>>();
  agentPinFlights.set(client, flights);

  return flights;
}

function accountIn(client: QueryClient): string | undefined {
  const account = appStateIn(client)?.account;

  return account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;
}

const selectTaskSections = (state: AppStateSnapshot): TaskSections =>
  selectListedTasks(state).taskSections ?? NO_TASK_SECTIONS;

const selectRepositoryPins = (state: AppStateSnapshot): readonly RepositoryPin[] =>
  selectListedTasks(state).repositoryPins ?? NO_REPOSITORY_PINS;

const selectTaskAgentPins = (state: AppStateSnapshot): readonly TaskAgentPin[] =>
  selectListedTasks(state).taskAgentPins ?? NO_TASK_AGENT_PINS;

function withSectionWrites(
  state: AppStateSnapshot,
  writes: readonly TaskSectionWrite[],
  now: number,
): AppStateSnapshot {
  const sections = writes.reduce(
    (laid, write) => applySectionWrite(laid, write, now),
    state.tasks.taskSections ?? NO_TASK_SECTIONS,
  );

  return { ...state, tasks: { ...state.tasks, taskSections: sections } };
}

function withAgentPinMoves(state: AppStateSnapshot, moves: readonly PinMove[]): AppStateSnapshot {
  const placed = new Map(moves.flatMap((move) => (move.agent ? [[move.id, move.position]] : [])));
  const pins = state.tasks.taskAgentPins;

  if (placed.size === 0 || pins === undefined) return state;

  const moved = pins.map((pin) => {
    const position = placed.get(pin.agentId);

    return position === undefined ? pin : { ...pin, pinPosition: position };
  });

  return { ...state, tasks: { ...state.tasks, taskAgentPins: moved } };
}

export interface PinWrites {
  onMarkTask: (taskId: string, mark: TaskMark) => Promise<boolean>;
  onPinRepository: (repository: string, pinned: boolean) => void;
  onPinAgent: (agentId: string, pinned: boolean) => void;
  onMovePins: (moves: readonly PinMove[], putBack?: () => void) => void;
  onWriteSections: (writes: readonly TaskSectionWrite[]) => void;
}

interface PinViews {
  pinnedRepositories: readonly string[];
  taskAgentPins: readonly TaskAgentPin[];
  taskSections: TaskSections;
}

export type Pins = PinWrites & PinViews;

export function useTaskSections(): TaskSections {
  return useQuery({ ...appStateQuery, select: selectTaskSections }).data ?? NO_TASK_SECTIONS;
}

function usePinViews(): PinViews {
  const taskSections = useTaskSections();

  const repositoryPins =
    useQuery({ ...appStateQuery, select: selectRepositoryPins }).data ?? NO_REPOSITORY_PINS;

  const taskAgentPins =
    useQuery({ ...appStateQuery, select: selectTaskAgentPins }).data ?? NO_TASK_AGENT_PINS;

  const pinnedRepositories = useMemo(
    () => repositoryPins.map((pin) => pin.repository),
    [repositoryPins],
  );

  return { pinnedRepositories, taskAgentPins, taskSections };
}

export function useSectionWrites(): PinWrites["onWriteSections"] {
  const toast = useToast();
  const client = useQueryClient();
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const { mutateAsync: sendSections } = useMutationCalls(actMutation(ACT_KIND.TASKS_WRITE_SECTION));

  return (writes) => {
    const [first, ...rest] = writes;

    if (first === undefined || fixture) return;
    const asked = askKept(sendSections({ writes: [first, ...rest] }));
    const now = Date.now();
    drawAhead(client, (state) => withSectionWrites(state, writes, now), asked);
    asked.then((changed) => {
      if (changed.kept) return;
      toast({
        replayUnmasked: true,
        words: SECTION_WRITE_FAILED_NOTE,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.SECTION_WRITE, cause: changed.cause },
      });
    });
  };
}

export function useAgentPinWrite(): PinWrites["onPinAgent"] {
  const client = useQueryClient();
  const toast = useToast();
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const agentPinDoors = useTaskRowDoors(ROW_WRITE.AGENT_PIN.kind);
  const sendAgentPin = agentPinDoors.send;

  const askAgentPin = (agentId: string, pinned: boolean): Promise<AgentPinAsked> => {
    const flights = flightsOf(client);
    const pressedBy = accountIn(client);

    const asked = (flights.get(agentId) ?? Promise.resolve()).then(
      (): Promise<AgentPinAsked> | AgentPinAsked =>
        accountIn(client) === pressedBy
          ? sendAgentPin({ agentId, pinned }).then(
              (answer) => ("agent" in answer ? AGENT_PIN_ASKED.CHANGED : { refused: answer }),
              (cause: unknown) => ({ refused: cause }),
            )
          : AGENT_PIN_ASKED.UNASKED,
    );

    flights.set(agentId, asked);
    asked.then(() => {
      if (flights.get(agentId) === asked) flights.delete(agentId);
    });

    return asked;
  };

  const pinAgent = (agentId: string, pinned: boolean) => {
    if (fixture) return;

    const pressed = pressRows(ROW_WRITE.AGENT_PIN, agentPinDoors, [
      { id: agentId, after: { pinned, position: null } },
    ]);

    askAgentPin(agentId, pinned).then((asked) => {
      if (asked === AGENT_PIN_ASKED.CHANGED) {
        pressed.keep(pinned ? AGENT_PINNED_NOTES.PIN : AGENT_PINNED_NOTES.UNPIN);

        return;
      }

      if (asked === AGENT_PIN_ASKED.UNASKED) return;
      toast({
        replayUnmasked: true,
        words: pinned ? AGENT_PIN_FAILED_NOTES.PIN : AGENT_PIN_FAILED_NOTES.UNPIN,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.AGENT_PIN, cause: asked.refused, about: { agentId } },
      });
    });
  };

  return pinAgent;
}

export function usePinWrites(typedNames: () => TaskNames): PinWrites {
  const client = useQueryClient();
  const toast = useToast();
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const taskPinDoors = useTaskRowDoors(ROW_WRITE.TASK_PIN.kind, typedNames);
  const agentPinDoors = useTaskRowDoors(ROW_WRITE.AGENT_PIN.kind, typedNames);
  const sendTaskPin = taskPinDoors.send;
  const sendAgentPin = agentPinDoors.send;
  const collections = useTaskListCollections();

  const { mutateAsync: sendRepositoryPin } = useMutationCalls(
    actMutation(ACT_KIND.TASKS_PIN_REPOSITORY),
  );

  const writeSections = useSectionWrites();
  const pinAgent = useAgentPinWrite();

  const markTask = (taskId: string, mark: TaskMark): Promise<boolean> => {
    if (fixture) return Promise.resolve(false);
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
        replayUnmasked: true,
        words: MARK_FAILED_NOTES[mark],
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.TASK_MARK, cause: changed.cause, about: { taskId } },
      });

      return false;
    });
  };

  const pinRepository = (repository: string, pinned: boolean) => {
    if (fixture) return;
    askKept(sendRepositoryPin({ repository, pinned })).then((changed) => {
      if (changed.kept) return;
      toast({
        replayUnmasked: true,
        words: pinned ? REPOSITORY_PIN_FAILED_NOTES.PIN : REPOSITORY_PIN_FAILED_NOTES.UNPIN,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.REPOSITORY_PIN, cause: changed.cause },
      });
    });
  };

  const movePins = (moves: readonly PinMove[], putBack?: () => void) => {
    if (fixture || moves.length === 0) return;
    const pressedBy = accountIn(client);

    const asked = moves.map(({ agent, id, position }) => {
      const flights = flightsOf(client);

      const flight: Promise<Kept | undefined> = agent
        ? (flights.get(id) ?? Promise.resolve(true)).then(() =>
            accountIn(client) === pressedBy
              ? sendAgentPin({ agentId: id, pinned: true, position }).then(
                  (answer) => ("agent" in answer ? KEPT : notKept(answer)),
                  notKept,
                )
              : undefined,
          )
        : askKept(sendTaskPin({ taskId: id, pinned: true, position }));

      if (agent) flights.set(id, flight);

      return flight.then((changed) => {
        if (agent && flights.get(id) === flight) flights.delete(id);

        return changed;
      });
    });

    const settled = Promise.all(asked);
    drawAhead(client, (state) => withAgentPinMoves(state, moves), settled);
    const plans = moves.filter((move) => !move.agent && collections.tasks.has(move.id));

    if (plans.length > 0) {
      createTransaction({ mutationFn: () => settled }).mutate(() => {
        for (const { id, position } of plans) {
          collections.tasks.update(id, (task) => {
            task.pinPosition = position;
          });
        }
      });
    }

    settled.then((answers) => {
      const asked = answers.filter((answer) => answer !== undefined);

      if (asked.every((answer) => answer.kept)) return;
      putBack?.();
      toast({
        replayUnmasked: true,
        words: PIN_MOVE_FAILED_NOTE,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.PIN_MOVE, cause: firstNotKept(asked)?.cause },
      });
    });
  };

  return {
    onMarkTask: markTask,
    onPinRepository: pinRepository,
    onPinAgent: pinAgent,
    onMovePins: movePins,
    onWriteSections: writeSections,
  };
}

export function usePins(typedNames: () => TaskNames): Pins {
  return { ...usePinViews(), ...usePinWrites(typedNames) };
}
