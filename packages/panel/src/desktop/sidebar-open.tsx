import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_REGION } from "@repo/features/tasks-model";
import { Struct } from "effect";
import type React from "react";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { TaskAgentsControl } from "../tasks/use-agents.js";
import type { SidebarPin, SidePanelControl } from "../tasks/use-side-panel.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import type { OpenedTask } from "./task-actions.js";

const OPENING_FIELDS = [
  "boundFor",
  "taskView",
  "activeTaskId",
  "region",
  "mainTabs",
  "sidePanel",
  "agents",
  "tabKeys",
  "taskPlaceStands",
  "agentView",
] as const satisfies readonly (keyof TasksControl)[];

type OpeningField = (typeof OPENING_FIELDS)[number];

export type SidebarTasksControl = Omit<TasksControl, OpeningField> & {
  readonly sidePanel: Pick<SidePanelControl, "pins" | "onPlacePins" | "onUnpin">;
  readonly agents: Pick<TaskAgentsControl, "models">;
  readonly agentView: Pick<TasksControl["agentView"], "onOpen">;
};

export interface SidebarOpen {
  readonly tasks: TasksControl;
  readonly opened: OpenedTask | undefined;
  readonly watched: string | undefined;
  readonly marking: boolean;
}

export interface OpenMarks {
  readonly current: (open: SidebarOpen, taskId: string) => boolean;
  readonly marked: (open: SidebarOpen, taskId: string, pin: SidebarPin | undefined) => boolean;
  readonly unread: (open: SidebarOpen, task: TaskSummary) => boolean;
}

interface OpenStore {
  readonly now: () => SidebarOpen;
  readonly subscribe: (heard: () => void) => () => void;
  readonly set: (open: SidebarOpen) => void;
}

const UNREAD = Symbol("unread");

function openStore(first: SidebarOpen): OpenStore {
  let open = first;
  const listeners = new Set<() => void>();

  return {
    now: () => open,
    subscribe: (heard) => {
      listeners.add(heard);

      return () => listeners.delete(heard);
    },
    set: (next) => {
      open = next;

      for (const heard of listeners) heard();
    },
  };
}

const SidebarOpenContext = createContext<OpenStore | undefined>(undefined);

function heldOf(tasks: TasksControl): SidebarTasksControl {
  const opening: readonly string[] = OPENING_FIELDS;
  const held = Object.fromEntries(Object.entries(tasks).filter(([key]) => !opening.includes(key)));
  const { pins, onPlacePins, onUnpin } = tasks.sidePanel;

  // SAFETY: `held` is the tab's own fields less the opening ones, which is the column's tab without its side panel, agents, and agent view, given here.
  return {
    ...(held as Omit<TasksControl, OpeningField>),
    sidePanel: { pins, onPlacePins, onUnpin },
    agents: { models: tasks.agents.models },
    agentView: { onOpen: tasks.agentView.onOpen },
  };
}

function sameHeld(was: SidebarTasksControl, now: SidebarTasksControl): boolean {
  const keys = Struct.keys(now);

  if (keys.length !== Object.keys(was).length) return false;
  const { sidePanel: panelWas } = was;
  const { sidePanel: panelNow } = now;

  return (
    keys.every(
      (key) =>
        key === "sidePanel" || key === "agents" || key === "agentView" || was[key] === now[key],
    ) &&
    panelWas.pins === panelNow.pins &&
    panelWas.onPlacePins === panelNow.onPlacePins &&
    panelWas.onUnpin === panelNow.onUnpin &&
    was.agents.models === now.agents.models &&
    was.agentView.onOpen === now.agentView.onOpen
  );
}

function sameOpen(was: SidebarOpen, now: SidebarOpen): boolean {
  return (
    was.tasks === now.tasks &&
    was.opened === now.opened &&
    was.watched === now.watched &&
    was.marking === now.marking
  );
}

function useOpenStore(): OpenStore {
  const store = useContext(SidebarOpenContext);

  if (store === undefined) throw new Error("A part of the sidebar was drawn outside it.");

  return store;
}

function useOpenedTask(tasks: Pick<TasksControl, "region" | "agents">): OpenedTask | undefined {
  const { region, agents } = tasks;
  const task = region.kind === TASK_REGION.READY ? region.task : undefined;

  return useMemo(() => (task === undefined ? undefined : { task, agents }), [task, agents]);
}

export function useHeldSidebarTasks(tasks: TasksControl): SidebarTasksControl {
  const held = useRef<SidebarTasksControl | undefined>(undefined);
  const now = heldOf(tasks);

  if (held.current === undefined || !sameHeld(held.current, now)) held.current = now;

  return held.current;
}

export function SidebarOpenProvider({
  tasks,
  watched,
  children,
}: {
  tasks: TasksControl;
  watched: string | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const opened = useOpenedTask(tasks);
  const [store] = useState(() => openStore({ tasks, opened, watched, marking: false }));

  useLayoutEffect(() => {
    const open: SidebarOpen = { tasks, opened, watched, marking: store.now().marking };

    if (!sameOpen(store.now(), open)) store.set(open);
  });

  return <SidebarOpenContext value={store}>{children}</SidebarOpenContext>;
}

export function useSidebarMarking(marking: boolean): void {
  const store = useOpenStore();

  useLayoutEffect(() => {
    const open = store.now();

    if (open.marking !== marking) store.set({ ...open, marking });
  }, [store, marking]);
}

export function useSidebarOpen<Answer>(
  select: (open: SidebarOpen) => Answer,
  same: (was: Answer, now: Answer) => boolean = Object.is,
): Answer {
  const store = useOpenStore();
  const kept = useRef<Answer | typeof UNREAD>(UNREAD);

  return useSyncExternalStore(store.subscribe, () => {
    const now = select(store.now());
    const was = kept.current;

    if (was !== UNREAD && same(was, now)) return was;
    kept.current = now;

    return now;
  });
}
