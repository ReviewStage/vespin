import { NEEDS_YOU } from "@repo/features/inbox-list-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  MANAGER_WORDS,
  TASK_PRIORITY_WORDS,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import {
  TASK_PRIORITY_ORDER,
  TASK_STATUS_ORDER,
  type TaskStanding,
  type TaskSummary,
} from "@repo/features/task-wire";
import { priorityOf, statusOf } from "@repo/features/tasks-page-model";
import {
  ASK_WORDS_FIT,
  AskWords,
  CHIP_LOOK,
  CHIP_SIZE,
  Chip,
  type ChipLook,
  ChipName,
  dropBelowStart,
  type MenuSubject,
  RowCount,
  STATUS_TONE,
  TaskPriorityMark,
  TaskStatusMark,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { actorName, creatorActor } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorMark, actorCard } from "../actor-ref.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { useActorDoor } from "../person-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { type ShownAsk, useTaskAsk } from "../tasks/shown-ask.js";
import {
  managerRefOf,
  NO_ASSIGNEE,
  NO_MANAGER,
  useAssigneeRows,
  useManagerRows,
} from "../tasks/task-standing.js";
import { STANDING_WITHDRAWN, useStandingWrites } from "../tasks/use-standing-writes.js";
import { useTaskMaker } from "../tasks/use-task-origin.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useToast } from "../toast.js";
import { ActionMenu } from "./action-menu.js";

const UNCHANGED_LINE = "The task could not be changed. Try again.";

export function taskSubject(
  task: Pick<TaskSummary, "name" | "status">,
  repository: string | undefined,
  key: string | undefined,
): MenuSubject {
  const status = statusOf(task);

  const detail = [repository, TASK_STATUS_WORDS[status], key].filter(
    (part): part is string => part !== undefined,
  );

  return { mark: <TaskStatusMark status={status} />, name: task.name, detail: detail.join(" · ") };
}

type ChipTask = Pick<TaskSummary, "status" | "priority" | "assignee">;

export function standsAt(task: TaskSummary, standing: TaskStanding): boolean {
  if (standing.status !== undefined) return statusOf(task) === standing.status;

  if (standing.assigneeId !== undefined) {
    return (task.assignee?.userId ?? null) === standing.assigneeId;
  }

  if (standing.managerAgentId !== undefined) {
    return (task.manager?.agentId ?? null) === standing.managerAgentId;
  }

  return priorityOf(task) === standing.priority;
}

export interface StandingDoor {
  readonly set: (
    task: TaskSummary,
    standing: TaskStanding,
    onRefused?: () => void,
  ) => Promise<void>;
  readonly dialog: React.JSX.Element;
}

export function useStandingDoor(tasks: Pick<TasksControl, "typedNamesNow">): StandingDoor {
  const toast = useToast();
  const { members } = useMemberDirectory();
  const { onSetTaskStanding, dialog } = useStandingWrites(tasks.typedNamesNow);
  const collections = useTaskListCollections();

  const set: StandingDoor["set"] = (task, standing, onRefused) => {
    if (standsAt(task, standing)) return Promise.resolve();
    const assigneeName = members?.find((member) => member.userId === standing.assigneeId)?.name;
    const { managerAgentId } = standing;
    const managed = managerAgentId ? collections.agents.get(managerAgentId) : undefined;
    const manager = managed === undefined ? undefined : managerRefOf(managed);

    return onSetTaskStanding(task.id, standing, { assigneeName, manager }).then((kept) => {
      if (kept.kept) return;
      onRefused?.();

      if (kept.cause === STANDING_WITHDRAWN) return;
      toast({
        words: UNCHANGED_LINE,
        replayUnmasked: true,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.TASK_STANDING,
          cause: kept.cause,
          about: { taskId: task.id, workspaceId: task.workspaceId },
        },
      });
    });
  };

  return { set, dialog };
}

function StandingChip<T extends string>({
  label,
  value,
  order,
  words,
  mark,
  look,
  card,
  masked,
  onPick,
}: {
  label: string;
  value: T;
  order: readonly T[];
  words: Readonly<Record<T, string>>;
  mark: (value: T) => React.JSX.Element;
  look: ChipLook;
  card?: ReactNode;
  masked?: ((value: T) => boolean) | undefined;
  onPick: (value: T) => void;
}): React.JSX.Element {
  const { drawn, close, trigger } = useMenu(true);
  const name = `${label}: ${words[value]}`;
  const hidden = (each: T) => masked?.(each) === true;

  return (
    <>
      <Tooltip label={name} card={card}>
        <Chip
          look={look}
          size={CHIP_SIZE.COMPACT}
          iconOnly
          aria-label={name}
          {...trigger(dropBelowStart)}
        >
          {hidden(value) ? <ReplayMask>{mark(value)}</ReplayMask> : mark(value)}
          <ChipName>
            {hidden(value) ? <ReplayMask>{words[value]}</ReplayMask> : words[value]}
          </ChipName>
        </Chip>
      </Tooltip>
      {drawn === undefined ? null : (
        <ActionMenu
          label={label}
          menu={drawn}
          replayUnmasked
          groups={[
            order.map((each) => ({
              label: words[each],
              icon: hidden(each) ? <ReplayMask>{mark(each)}</ReplayMask> : mark(each),
              replayMasked: hidden(each),
              checked: each === value,
              onSelect: () => {
                if (each !== value) onPick(each);
              },
            })),
          ]}
          onClose={close}
        />
      )}
    </>
  );
}

export function PriorityChip({
  task,
  look,
  onStanding,
}: {
  task: ChipTask;
  look: ChipLook;
  onStanding: (standing: TaskStanding) => void;
}): React.JSX.Element {
  return (
    <StandingChip
      label="Priority"
      value={priorityOf(task)}
      order={TASK_PRIORITY_ORDER}
      words={TASK_PRIORITY_WORDS}
      mark={(priority) => <TaskPriorityMark priority={priority} />}
      look={look}
      onPick={(priority) => onStanding({ priority })}
    />
  );
}

export function AssigneeChip({
  task,
  look,
  onStanding,
}: {
  task: ChipTask;
  look: ChipLook;
  onStanding: (standing: TaskStanding) => void;
}): React.JSX.Element {
  const person = usePerson(task.assignee);
  const value = task.assignee?.userId ?? NO_ASSIGNEE;
  const rows = useAssigneeRows(task.assignee);
  const words = Object.fromEntries(rows.map((row) => [row.id, row.label]));
  const icons = new Map(rows.map((row) => [row.id, row.icon]));

  return (
    <StandingChip
      label="Assignee"
      value={value}
      order={rows.map((row) => row.id)}
      words={words}
      mark={(id) => <>{icons.get(id)}</>}
      look={look}
      card={task.assignee === undefined ? undefined : actorCard(person)}
      masked={(id) => id !== NO_ASSIGNEE}
      onPick={(id) => onStanding({ assigneeId: id === NO_ASSIGNEE ? null : id })}
    />
  );
}

export function ManagerChip({
  task,
  look,
  onStanding,
}: {
  task: Pick<TaskSummary, "workspaceId" | "manager">;
  look: ChipLook;
  onStanding: (standing: TaskStanding) => void;
}): React.JSX.Element {
  const value = task.manager?.agentId ?? NO_MANAGER;
  const rows = useManagerRows(task.workspaceId, task.manager);
  const words = Object.fromEntries(rows.map((row) => [row.id, row.label]));
  const icons = new Map(rows.map((row) => [row.id, row.icon]));

  return (
    <StandingChip
      label={MANAGER_WORDS}
      value={value}
      order={rows.map((row) => row.id)}
      words={words}
      mark={(id) => <>{icons.get(id)}</>}
      look={look}
      masked={(id) => id !== NO_MANAGER}
      onPick={(id) => onStanding({ managerAgentId: id === NO_MANAGER ? null : id })}
    />
  );
}

export function StatusChip({
  task,
  look,
  onStanding,
}: {
  task: ChipTask;
  look: ChipLook;
  onStanding: (standing: TaskStanding) => void;
}): React.JSX.Element {
  return (
    <StandingChip
      label="Status"
      value={statusOf(task)}
      order={TASK_STATUS_ORDER}
      words={TASK_STATUS_WORDS}
      mark={(status) => <TaskStatusMark status={status} />}
      look={look}
      onPick={(status) => onStanding({ status })}
    />
  );
}

export function WaitingCount({ count }: { count: number }): React.JSX.Element | null {
  return (
    <RowCount
      value={count}
      noun={count === 1 ? NEEDS_YOU.COUNT.one : NEEDS_YOU.COUNT.many}
      tone={STATUS_TONE.ATTENTION}
    />
  );
}

export function WaitingAsk({
  ask,
  children,
}: {
  ask: ShownAsk | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      {ask === undefined ? null : <AskWords words={ask.words} fit={ASK_WORDS_FIT.CELL} />}
      {children}
    </>
  );
}

export function TaskWaiting({
  taskId,
  count,
}: {
  taskId: string;
  count: number;
}): React.JSX.Element {
  const ask = useTaskAsk(count === 0 ? undefined : taskId);

  return (
    <WaitingAsk ask={ask}>
      <WaitingCount count={count} />
    </WaitingAsk>
  );
}

export function CreatorFace({
  task,
  onOpen,
}: {
  task: TaskSummary;
  onOpen: () => void;
}): React.JSX.Element {
  const creator = creatorActor(task, useMemberDirectory(), undefined);
  const maker = useTaskMaker(task);
  const shown = maker?.actor ?? creator;
  const door = useActorDoor(creator);

  return (
    <Tooltip label={actorName(shown)} card={actorCard(shown)}>
      <Chip
        look={CHIP_LOOK.TOOLBAR}
        size={CHIP_SIZE.COMPACT}
        iconOnly
        data-task-creator=""
        onClick={door ?? onOpen}
      >
        <ReplayMask>
          <ActorMark
            actor={shown}
            size={ACTOR_SIZE.MARK}
            forWhom={maker === undefined ? undefined : creator}
          />
          <ChipName>{actorName(shown)}</ChipName>
        </ReplayMask>
      </Chip>
    </Tooltip>
  );
}
