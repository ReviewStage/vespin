import { subTaskCount, subTasksOf, taskFinished } from "@repo/features/task-list-model";
import {
  CHANGE_RELATION,
  REMOVE_RELATION,
  TASK_RELATION_ORDER,
} from "@repo/features/task-relation-model";
import { TASK_RELATION_WORDS } from "@repo/features/task-standing-words";
import {
  TASK_RELATION_KIND,
  type Task,
  type TaskRelationKind,
  type TaskSummary,
} from "@repo/features/task-wire";
import { renamedTasks } from "@repo/features/tasks-model";
import {
  BUTTON_SIZE,
  GROUP_ACTIONS,
  GROUP_HEADING,
  GROUP_LOOK,
  GroupAction,
  GroupHeader,
  IconButton,
  type MenuRow,
  POPOVER_ALIGN,
  PROGRESS_COUNT_LOOK,
  ProgressCount,
  Tooltip,
} from "@repo/ui";
import { LinkIcon, PlusIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useId, useMemo, useRef, useState } from "react";
import {
  TASKS_BELOW,
  type TaskListRows,
  useTaskListRows,
  useTasksBelow,
} from "../task-list-collections.js";
import type { DescriptionRoom } from "../tasks/description-body.js";
import { RelationKindPill } from "../tasks/relation-kind-pill.js";
import {
  type TaskRelationDoor,
  TaskRelationIcon,
  TaskRelationMenu,
} from "../tasks/task-relation-menu.js";
import {
  type TaskRelationWrites,
  useTaskRelationWrites,
} from "../tasks/use-task-relation-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import type { MenuEntry } from "./action-menu.js";
import type { QuickAdd } from "./quick-add.js";
import { type RelatedTaskRow, RelatedTasks } from "./related-tasks.js";
import { chipSubmenu } from "./standing-submenus.js";

const GROUP_WORDS = {
  SUB_TASKS: "Sub-tasks",
  RELATIONS: "Task relations",
} as const;

const ADD_WORDS = {
  LINK_SUB_TASK: "Link existing task",
  NEW_SUB_TASK: "New sub-task",
  RELATION: "Add task relation",
} as const;

const ADDING_LIST = "New sub-tasks";

const RELATIONS_NOUN = { one: "task relation", many: "task relations" } as const;

const UNLISTED_TASK_NAME = "Task";

const SUB_TASKS_OF = "Sub-tasks of";

const KIND_ROWS: readonly MenuRow[] = TASK_RELATION_ORDER.map((kind) => ({
  id: kind,
  label: TASK_RELATION_WORDS[kind],
  icon: <TaskRelationIcon kind={kind} />,
}));

function kindOf(id: string): TaskRelationKind | undefined {
  return TASK_RELATION_ORDER.find((kind) => kind === id);
}

interface RelationDoors {
  readonly onChange: (to: TaskRelationKind) => void;
  readonly onRemove: () => void;
}

function relationDoors(
  writes: TaskRelationWrites,
  task: Task,
  other: TaskSummary,
  kind: TaskRelationKind,
): RelationDoors {
  return {
    onChange: (to) => {
      if (to !== kind) writes.onChangeTaskRelation(task.id, { taskId: other.id, from: kind, to });
    },
    onRemove: () => {
      switch (kind) {
        case TASK_RELATION_KIND.BLOCKED_BY:
        case TASK_RELATION_KIND.BLOCKS:
          writes.onRemoveTaskBlock(task.id, kind, other.id);

          return;
        case TASK_RELATION_KIND.SUB_TASK:
          writes.onRemoveTaskParent(other.id);

          return;
        case TASK_RELATION_KIND.PARENT:
          writes.onRemoveTaskParent(task.id);

          return;
      }
    },
  };
}

function relationMenu(kind: TaskRelationKind, doors: RelationDoors): readonly MenuEntry[][] {
  const change = chipSubmenu(CHANGE_RELATION, KIND_ROWS, kind, (id) => {
    const picked = kindOf(id);

    if (picked !== undefined) doors.onChange(picked);
  });

  return [[change, { label: REMOVE_RELATION, onSelect: doors.onRemove }]];
}

function RelationAdd({
  task,
  door,
  kind,
  label,
  icon,
}: {
  task: Task;
  door: TaskRelationDoor;
  kind?: TaskRelationKind | undefined;
  label: string;
  icon: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <GroupAction>
      <span className="plan-relation-add relative inline-flex" ref={box}>
        <Tooltip label={open ? undefined : label}>
          <IconButton
            ref={button}
            icon={icon}
            label={label}
            size={BUTTON_SIZE.COMPACT}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={() => setOpen(!open)}
          />
        </Tooltip>
        {drawn.mounted ? (
          <TaskRelationMenu
            id={menuId}
            task={task}
            door={door}
            kind={kind}
            align={POPOVER_ALIGN.END}
            leaving={drawn.leaving}
            menuRef={drawn.ref}
            onClose={close}
            onLeave={(left) => {
              if (!(left instanceof Node && box.current?.contains(left))) setOpen(false);
            }}
          />
        ) : null}
      </span>
    </GroupAction>
  );
}

function subTaskRows(
  tasks: readonly TaskSummary[],
  task: Task,
  opened: ReadonlySet<string>,
  onFold: (taskId: string) => void,
  menuOf: (subTask: TaskSummary) => readonly MenuEntry[][],
): RelatedTaskRow[] {
  const rows: RelatedTaskRow[] = [];
  const walked = new Set([task.id]);

  const draw = (parentId: string, depth: number) => {
    for (const subTask of subTasksOf(tasks, parentId)) {
      if (walked.has(subTask.id)) continue;
      walked.add(subTask.id);
      const under = subTasksOf(tasks, subTask.id).filter((each) => !walked.has(each.id));
      const open = opened.has(subTask.id);
      const menu = depth === 0 ? menuOf(subTask) : undefined;
      rows.push({
        task: subTask,
        depth,
        ...(under.length !== 0 && {
          fold: {
            open,
            onOpenChange: (asked: boolean) => {
              if (asked !== open) onFold(subTask.id);
            },
            label: `${SUB_TASKS_OF} ${subTask.name}`,
          },
        }),
        ...(menu !== undefined && { menu }),
      });

      if (open) draw(subTask.id, depth + 1);
    }
  };

  draw(task.id, 0);

  return rows;
}

interface BlockTask {
  readonly task: TaskSummary;
  readonly listed: boolean;
}

function blockTasks(
  task: Task,
  rows: TaskListRows,
  ids: readonly string[] | undefined,
): readonly BlockTask[] {
  return (ids ?? []).map((id) => {
    const listed = rows.task(id);

    if (listed !== undefined && listed.workspaceId === task.workspaceId) {
      return { task: listed, listed: true };
    }

    const unlisted: TaskSummary = {
      id,
      workspaceId: task.workspaceId,
      name: UNLISTED_TASK_NAME,
      repository: null,
      createdAt: 0,
      updatedAt: 0,
    };

    return { task: unlisted, listed: false };
  });
}

export function OverviewRelations({
  task,
  tasks,
  door,
  quick,
  room,
  onOpenTask,
}: {
  task: Task;
  tasks: TasksControl;
  door: TaskRelationDoor;
  quick: QuickAdd;
  room: DescriptionRoom;
  onOpenTask: (taskId: string) => void;
}): React.JSX.Element {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [subTasksOpen, setSubTasksOpen] = useState(true);

  const newSubTask = () => {
    setSubTasksOpen(true);
    quick.open();
  };

  const fold = (taskId: string) =>
    setOpened((held) => {
      const next = new Set(held);

      if (!next.delete(taskId)) next.add(taskId);

      return next;
    });

  const writes = useTaskRelationWrites();

  const doorsOf = (other: TaskSummary, kind: TaskRelationKind) =>
    relationDoors(writes, task, other, kind);

  const below = useTasksBelow([task.id], TASKS_BELOW.DESCENDANTS, task.workspaceId);
  const family = useMemo(() => renamedTasks(below, tasks.typedNames), [below, tasks.typedNames]);
  const rows = useTaskListRows(tasks.typedNames);

  const subTasks = subTaskRows(family, task, opened, fold, (subTask) =>
    relationMenu(TASK_RELATION_KIND.SUB_TASK, doorsOf(subTask, TASK_RELATION_KIND.SUB_TASK)),
  );

  const count = subTaskCount(task, subTasksOf(family, task.id));

  const sides = [
    { kind: TASK_RELATION_KIND.BLOCKED_BY, related: blockTasks(task, rows, task.blockedBy) },
    { kind: TASK_RELATION_KIND.BLOCKS, related: blockTasks(task, rows, task.blocks) },
  ] as const;

  const relations: RelatedTaskRow[] = sides.flatMap(({ kind, related }) =>
    related.map(({ task: other, listed }) => {
      const settled = listed && taskFinished(other);
      const blocker = kind === TASK_RELATION_KIND.BLOCKED_BY;
      const doors = doorsOf(other, kind);

      return {
        task: other,
        relationWords: TASK_RELATION_WORDS[kind],
        relation: (
          <ReplayUnmask>
            <RelationKindPill
              kind={kind}
              kinds={TASK_RELATION_ORDER}
              words={TASK_RELATION_WORDS}
              icon={(each) => <TaskRelationIcon kind={each} />}
              attention={blocker && !settled}
              onChange={doors.onChange}
              onRemove={doors.onRemove}
            />
          </ReplayUnmask>
        ),
        menu: relationMenu(kind, doors),
        unlisted: !listed,
      };
    }),
  );

  const subTasksHeld = subTasks.length > 0 || quick.shown;

  return (
    <div className="overview-relations -mx-row-inset mb-block-gap flex flex-col gap-block-gap">
      <ReplayUnmask>
        <GroupHeader
          heading={GROUP_HEADING.NONE}
          label={GROUP_WORDS.SUB_TASKS}
          look={GROUP_LOOK.SECTION}
          mark={
            count.total === 0 ? undefined : (
              <ProgressCount
                done={count.finished}
                total={count.total}
                label={`${count.finished} of ${count.total} sub-tasks finished`}
                look={PROGRESS_COUNT_LOOK.BADGE}
              />
            )
          }
          fold={
            subTasksHeld
              ? { open: subTasksOpen || quick.drafting, onOpenChange: setSubTasksOpen }
              : undefined
          }
          actions={
            <>
              <RelationAdd
                task={task}
                door={door}
                kind={TASK_RELATION_KIND.SUB_TASK}
                label={ADD_WORDS.LINK_SUB_TASK}
                icon={<LinkIcon />}
              />
              <GroupAction>
                <Tooltip label={ADD_WORDS.NEW_SUB_TASK} fixedCopy>
                  <IconButton
                    icon={<PlusIcon />}
                    label={ADD_WORDS.NEW_SUB_TASK}
                    size={BUTTON_SIZE.COMPACT}
                    onClick={newSubTask}
                  />
                </Tooltip>
              </GroupAction>
            </>
          }
          actionsShown={GROUP_ACTIONS.AT_REST}
        >
          {subTasksHeld ? (
            <RelatedTasks
              tasks={tasks}
              label={GROUP_WORDS.SUB_TASKS}
              rows={subTasks}
              adding={{ quick, label: ADDING_LIST }}
              room={room}
              onOpenTask={onOpenTask}
            />
          ) : null}
        </GroupHeader>
      </ReplayUnmask>
      {relations.length === 0 ? null : (
        <ReplayUnmask>
          <GroupHeader
            heading={GROUP_HEADING.NONE}
            label={GROUP_WORDS.RELATIONS}
            look={GROUP_LOOK.SECTION}
            count={{
              value: relations.length,
              noun: relations.length === 1 ? RELATIONS_NOUN.one : RELATIONS_NOUN.many,
            }}
            fold={{ defaultOpen: true }}
            actions={
              <RelationAdd task={task} door={door} label={ADD_WORDS.RELATION} icon={<PlusIcon />} />
            }
            actionsShown={GROUP_ACTIONS.AT_REST}
          >
            <RelatedTasks
              tasks={tasks}
              label={GROUP_WORDS.RELATIONS}
              rows={relations}
              room={room}
              onOpenTask={onOpenTask}
            />
          </GroupHeader>
        </ReplayUnmask>
      )}
    </div>
  );
}
