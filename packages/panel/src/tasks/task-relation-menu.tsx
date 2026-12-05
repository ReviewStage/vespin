import {
  NO_TASKS_MATCH,
  relationWhyNot,
  TASK_RELATION_MENU,
  TASK_RELATION_ORDER,
  TASK_RELATION_SEARCH,
  TASK_RELATION_VERBS,
  type TaskRelationSubject,
} from "@repo/features/task-relation-model";
import {
  TASK_BLOCK_CHANGE,
  TASK_RELATION_KIND,
  type TaskBlockRequest,
  type TaskRelationKind,
  type TaskSummary,
} from "@repo/features/task-wire";
import type { TaskNames } from "@repo/features/tasks-model";
import { taskKey } from "@repo/features/workspace-key";
import {
  type MenuHead,
  type MenuPanel,
  type MenuRow,
  POPOVER_ALIGN,
  type PopoverAlign,
  SEARCHABLE_MENU_LAYER,
  SearchableMenu,
  TaskStatusMark,
} from "@repo/ui";
import { CornerLeftUpIcon, GLYPH, HandIcon, NetworkIcon, OctagonMinusIcon } from "@repo/ui/icons";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useEffect, useId, useRef, useState } from "react";
import { useWorkspaceTasksWhileOpen } from "../task-list-collections.js";
import { useServiceTaskSearch } from "./use-service-task-search.js";

export function TaskRelationIcon({ kind }: { kind: TaskRelationKind }): React.JSX.Element {
  switch (kind) {
    case TASK_RELATION_KIND.BLOCKED_BY:
      return <OctagonMinusIcon aria-hidden="true" />;
    case TASK_RELATION_KIND.BLOCKS:
      return <HandIcon aria-hidden="true" />;
    case TASK_RELATION_KIND.SUB_TASK:
      return <GLYPH.SUB_TASK />;
    case TASK_RELATION_KIND.PARENT:
      return <CornerLeftUpIcon aria-hidden="true" />;
  }
}

export interface TaskRelationDoor {
  readonly workspaceName: string;
  readonly workspaceId: string | undefined;
  readonly typedNames: TaskNames;
  readonly onChange?: ((change: TaskBlockRequest) => void) | undefined;
  readonly onSetParent?: ((taskId: string, parentTaskId: string | null) => void) | undefined;
}

export interface TaskRelationAsk {
  readonly kind: TaskRelationKind;
  readonly request: number;
}

export interface TaskRelationsDoor extends TaskRelationDoor {
  readonly ask?: TaskRelationAsk | undefined;
  readonly onAsked?: ((request: number) => void) | undefined;
}

function kindSent(door: TaskRelationDoor, kind: TaskRelationKind): boolean {
  if (kind === TASK_RELATION_KIND.BLOCKED_BY || kind === TASK_RELATION_KIND.BLOCKS) {
    return door.onChange !== undefined;
  }

  return door.onSetParent !== undefined;
}

function sentKinds(door: TaskRelationDoor): readonly TaskRelationKind[] {
  return TASK_RELATION_ORDER.filter((kind) => kindSent(door, kind));
}

function relationRows(
  task: TaskRelationSubject,
  door: TaskRelationDoor,
  tasks: readonly TaskSummary[],
  kind: TaskRelationKind,
): readonly MenuRow[] {
  const byId = new Map(tasks.map((each) => [each.id, each]));

  return tasks.flatMap((each): MenuRow[] => {
    if (each.id === task.id) return [];
    const key = each.number === undefined ? undefined : taskKey(door.workspaceName, each.number);
    const disabled = relationWhyNot(task, each, kind, byId);

    return [
      {
        id: each.id,
        label: each.name,
        replayMasked: true,
        ...(each.status !== undefined && { icon: <TaskStatusMark status={each.status} /> }),
        ...(key !== undefined && { detail: key, terms: [key] }),
        ...(disabled !== undefined && { disabled }),
      },
    ];
  });
}

function relate(
  task: TaskRelationSubject,
  door: TaskRelationDoor,
  kind: TaskRelationKind,
  otherId: string,
): void {
  switch (kind) {
    case TASK_RELATION_KIND.BLOCKED_BY:
    case TASK_RELATION_KIND.BLOCKS:
      door.onChange?.({ change: TASK_BLOCK_CHANGE.ADD, relation: kind, taskId: otherId });

      return;
    case TASK_RELATION_KIND.SUB_TASK:
      door.onSetParent?.(otherId, task.id);

      return;
    case TASK_RELATION_KIND.PARENT:
      door.onSetParent?.(task.id, otherId);

      return;
  }
}

function kindOf(id: string): TaskRelationKind | undefined {
  return TASK_RELATION_ORDER.find((kind) => kind === id);
}

function kindRows(door: TaskRelationDoor): readonly MenuRow[] {
  return sentKinds(door).map((kind) => ({
    id: kind,
    label: TASK_RELATION_VERBS[kind].choose,
    icon: <TaskRelationIcon kind={kind} />,
  }));
}

export function TaskRelationMenu({
  id,
  task,
  door,
  kind: opened,
  align = POPOVER_ALIGN.START,
  embedded = false,
  leaving,
  menuRef,
  onClose,
  onPicked = onClose,
  onLeave,
}: {
  id: string;
  task: TaskRelationSubject;
  door: TaskRelationDoor;
  kind?: TaskRelationKind | undefined;
  align?: PopoverAlign | undefined;
  embedded?: boolean | undefined;
  leaving?: boolean | undefined;
  menuRef?: ((element: HTMLElement | null) => void) | undefined;
  onClose: () => void;
  onPicked?: (() => void) | undefined;
  onLeave: (left: EventTarget | null) => void;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<TaskRelationKind | undefined>(undefined);
  const kind = opened ?? chosen;
  const [query, setQuery] = useState("");
  useServiceTaskSearch(query, kind !== undefined);
  const tasks = useWorkspaceTasksWhileOpen(door.typedNames, door.workspaceId, kind !== undefined);
  const place = embedded ? { layer: SEARCHABLE_MENU_LAYER.EMBEDDED } : { align };

  if (kind === undefined) {
    return (
      <SearchableMenu
        {...place}
        replayUnmasked
        key={TASK_RELATION_MENU}
        id={id}
        label={TASK_RELATION_MENU}
        rows={kindRows(door)}
        value={undefined}
        noMatch={TASK_RELATION_MENU}
        leaving={leaving}
        ref={menuRef}
        onPick={(picked) => setChosen(kindOf(picked))}
        onClose={onClose}
        onLeave={onLeave}
      />
    );
  }

  const back =
    opened === undefined
      ? () => {
          setChosen(undefined);
          setQuery("");
        }
      : undefined;

  const head: MenuHead = {
    words: TASK_RELATION_VERBS[kind].head,
    ...(back !== undefined && { back: { label: TASK_RELATION_MENU, onBack: back } }),
  };

  return (
    <SearchableMenu
      replayUnmasked
      {...place}
      key={kind}
      id={id}
      label={TASK_RELATION_VERBS[kind].head}
      head={head}
      placeholder={TASK_RELATION_SEARCH[kind].find}
      rows={relationRows(task, door, tasks, kind)}
      value={undefined}
      noMatch={NO_TASKS_MATCH}
      onQuery={setQuery}
      leaving={leaving}
      ref={menuRef}
      onPick={(otherId) => {
        onPicked();
        relate(task, door, kind, otherId);
      }}
      onClose={back ?? onClose}
      onLeave={onLeave}
    />
  );
}

export function taskRelationMenuPanel(
  id: string,
  task: TaskRelationSubject,
  door: () => TaskRelationDoor,
): MenuPanel {
  return {
    label: TASK_RELATION_MENU,
    icon: <NetworkIcon />,
    panel: ({ back, close }) => (
      <TaskRelationMenu
        id={id}
        task={task}
        door={door()}
        embedded
        onClose={back}
        onPicked={close}
        onLeave={() => undefined}
      />
    ),
  };
}

export function TaskRelationAsked({
  task,
  door,
  ask,
  onAsked,
}: {
  task: TaskRelationSubject;
  door: TaskRelationDoor;
  ask: TaskRelationAsk | undefined;
  onAsked?: ((request: number) => void) | undefined;
}): React.JSX.Element | null {
  const [open, setOpen] = useState<TaskRelationAsk | undefined>(undefined);
  const [shown, setShown] = useState<TaskRelationAsk | undefined>(undefined);
  const drawn = useDisclosure(open !== undefined);
  const menuId = useId();
  const box = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const answered = useRef<number | undefined>(undefined);
  const [forTask, setForTask] = useState(task.id);

  if (forTask !== task.id) {
    setForTask(task.id);
    setOpen(undefined);
    setShown(undefined);
  }

  useEffect(() => {
    if (ask === undefined || ask.request === answered.current) return;
    answered.current = ask.request;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(ask);
    setShown(ask);
    onAsked?.(ask.request);
  }, [ask, onAsked]);

  const close = () => {
    setOpen(undefined);
    opener.current?.focus();
  };

  if (!drawn.mounted || shown === undefined) return null;

  return (
    <span className="task-relation-asked relative inline-flex" ref={box}>
      <TaskRelationMenu
        key={shown.request}
        id={menuId}
        task={task}
        door={door}
        kind={shown.kind}
        leaving={drawn.leaving}
        menuRef={drawn.ref}
        onClose={close}
        onLeave={(left) => {
          if (!(left instanceof Node && box.current?.contains(left))) close();
        }}
      />
    </span>
  );
}
