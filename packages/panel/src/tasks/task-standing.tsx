import type { ListedAgent } from "@repo/features/agent-wire";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskRelationSubject } from "@repo/features/task-relation-model";
import {
  MANAGER_WORDS,
  NO_ASSIGNEE_WORDS,
  NO_MANAGER_WORDS,
  TASK_PRIORITY_WORDS,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import {
  TASK_PRIORITY_ORDER,
  TASK_STATUS_ORDER,
  type TaskManagerRef,
  type TaskPriority,
  type TaskStanding,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import { noMatchWords, TERM } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BREADCRUMB_POPUP,
  Breadcrumbs,
  CHIP_LOOK,
  CHIP_WIDTH,
  type Crumb,
  ErrorState,
  GAP,
  Inline,
  type MenuRow,
  POPOVER_ALIGN,
  TaskPriorityMark,
  TaskStatusMark,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { ReplayUnmask, ReplayWords } from "@repo/ui/session-replay-marks";
import { type ReactNode, useState } from "react";
import { ACTOR_SIZE, ActorMark, UnassignedMark } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { failureShown } from "../failure-report.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { memberReadNote, memberRows } from "../member-rows.js";
import { Highlighted } from "../search-field.js";
import { Picker } from "../settings/picker-row.js";
import { useTaskCard } from "./chip-cards.js";
import { FollowingChip } from "./following-chip.js";
import { type RepositoryChooser, useRepositoryMenu } from "./repository-chip.js";
import { TaskRelationAsked, type TaskRelationsDoor } from "./task-relation-menu.js";
import { useManagerChoices } from "./workspace-managers.js";

export const TASK_CARD_STANDING = "task-card-standing flex flex-wrap items-center gap-tight-gap";

export const STATUS_ROWS: readonly MenuRow[] = TASK_STATUS_ORDER.map((status) => ({
  id: status,
  label: TASK_STATUS_WORDS[status],
  icon: <TaskStatusMark status={status} />,
}));

export const PRIORITY_ROWS: readonly MenuRow[] = TASK_PRIORITY_ORDER.map((priority) => ({
  id: priority,
  label: TASK_PRIORITY_WORDS[priority],
  icon: <TaskPriorityMark priority={priority} />,
}));

function statusOf(id: string): TaskStatus | undefined {
  return TASK_STATUS_ORDER.find((status) => status === id);
}

function priorityOf(id: string): TaskPriority | undefined {
  return TASK_PRIORITY_ORDER.find((priority) => priority === id);
}

export const NO_ASSIGNEE = "no-assignee";

function assigneeRows(
  members: readonly WorkspaceMember[] | undefined,
  readerId: string | undefined,
): readonly MenuRow[] {
  return [
    {
      id: NO_ASSIGNEE,
      label: NO_ASSIGNEE_WORDS,
      icon: <UnassignedMark size={ACTOR_SIZE.INLINE} decorative />,
    },
    ...memberRows(members, readerId).map((row) => ({
      id: row.member.userId,
      label: row.label,
      icon: row.icon,
      detail: row.detail,
      terms: row.terms,
      card: row.card,
      replayMasked: true,
    })),
  ];
}

export function useAssigneeRows(assignee: TaskSummary["assignee"]): readonly MenuRow[] {
  const { members, readerId } = useMemberDirectory();
  const person = usePerson(assignee);
  const value = assignee?.userId ?? NO_ASSIGNEE;
  const listed = assigneeRows(members, readerId);

  if (listed.some((row) => row.id === value)) return listed;

  return [
    ...listed,
    {
      id: value,
      label: assignee?.name ?? NO_ASSIGNEE_WORDS,
      icon: <ActorMark actor={person} size={ACTOR_SIZE.INLINE} />,
      replayMasked: assignee !== undefined,
    },
  ];
}

function TaskAssigneePicker({
  assignee,
  onPick,
}: {
  assignee: TaskSummary["assignee"];
  onPick: ((assigneeId: string | null) => void) | undefined;
}): React.JSX.Element {
  const { members, readerId, reading, refused, retry } = useMemberDirectory();
  const person = usePerson(assignee);

  return (
    <Picker
      replayUnmasked
      label="Assignee"
      value={assignee?.userId ?? NO_ASSIGNEE}
      valueLabel={assignee?.name ?? NO_ASSIGNEE_WORDS}
      valueIcon={
        assignee === undefined ? (
          <UnassignedMark size={ACTOR_SIZE.INLINE} decorative />
        ) : (
          <ActorMark actor={person} size={ACTOR_SIZE.INLINE} />
        )
      }
      rows={assigneeRows(members, readerId)}
      placeholder="Assign to"
      noMatch={noMatchWords(TERM.MEMBER)}
      note={memberReadNote({ reading, refused, retry })}
      align={POPOVER_ALIGN.START}
      width={CHIP_WIDTH.AUTO}
      look={CHIP_LOOK.TOOLBAR}
      disabled={onPick === undefined}
      onPick={(id) => {
        const picked = id === NO_ASSIGNEE ? null : id;

        if (picked !== (assignee?.userId ?? null)) onPick?.(picked);
      }}
    />
  );
}

export const NO_MANAGER = "no-manager";

function NoManagerMark(): React.JSX.Element {
  return <UnassignedMark size={ACTOR_SIZE.INLINE} decorative />;
}

export function ManagerMark({ face }: { face: ManagerFaceValue | undefined }): React.JSX.Element {
  return face === undefined ? (
    <GLYPH.MANAGER />
  ) : (
    <ManagerFace face={face} size={MANAGER_FACE_SIZE.WORDS} />
  );
}

export function managerRefOf(
  agent: Pick<ListedAgent, "id" | "title" | "face">,
): TaskManagerRef | undefined {
  return agent.face === undefined
    ? undefined
    : { agentId: agent.id, name: agent.title ?? MANAGER_WORDS, face: agent.face };
}

function managerRows(
  managers: readonly ListedAgent[],
  manager: TaskSummary["manager"],
): readonly MenuRow[] {
  const listed: readonly MenuRow[] = [
    { id: NO_MANAGER, label: NO_MANAGER_WORDS, icon: <NoManagerMark /> },
    ...managers.map((agent) => {
      const label = agent.title ?? MANAGER_WORDS;

      return {
        id: agent.id,
        label,
        icon: <ManagerMark face={agent.face} />,
        terms: [label],
        replayMasked: true,
      };
    }),
  ];

  if (manager === undefined || listed.some((row) => row.id === manager.agentId)) return listed;

  return [
    ...listed,
    {
      id: manager.agentId,
      label: manager.name,
      icon: <ManagerMark face={manager.face} />,
      replayMasked: true,
    },
  ];
}

export function useManagerRows(
  workspaceId: string | undefined,
  manager: TaskSummary["manager"],
): readonly MenuRow[] {
  return managerRows(useManagerChoices(workspaceId), manager);
}

function TaskManagerPicker({
  task,
  onPick,
}: {
  task: Pick<TaskSummary, "workspaceId" | "manager">;
  onPick: ((managerAgentId: string | null) => void) | undefined;
}): React.JSX.Element {
  const { manager } = task;

  return (
    <Picker
      replayUnmasked
      label={MANAGER_WORDS}
      value={manager?.agentId ?? NO_MANAGER}
      valueLabel={manager?.name ?? NO_MANAGER_WORDS}
      valueIcon={manager === undefined ? <NoManagerMark /> : <ManagerMark face={manager.face} />}
      rows={useManagerRows(task.workspaceId, manager)}
      placeholder="Set Manager"
      noMatch={noMatchWords(TERM.MANAGER)}
      align={POPOVER_ALIGN.START}
      width={CHIP_WIDTH.AUTO}
      look={CHIP_LOOK.TOOLBAR}
      disabled={onPick === undefined}
      onPick={(id) => {
        const picked = id === NO_MANAGER ? null : id;

        if (picked !== (manager?.agentId ?? null)) onPick?.(picked);
      }}
    />
  );
}

export interface TaskRepositoryDoor {
  readonly chooser: RepositoryChooser;
  readonly onChoose: (repository: string) => void;
  readonly openRequest?: number | undefined;
  readonly onAsked?: ((request: number) => void) | undefined;
  readonly note?: string | undefined;
}

export interface TaskStandingDoor {
  readonly workspaceName: string;
  readonly onSet?: ((standing: TaskStanding) => void | Promise<void>) | undefined;
  readonly repository?: TaskRepositoryDoor | undefined;
  readonly tasks?: readonly TaskSummary[] | undefined;
  readonly onOpenTask?: ((taskId: string) => void) | undefined;
  readonly relations?: TaskRelationsDoor | undefined;
  readonly inSight?: boolean | undefined;
  readonly pathless?: boolean | undefined;
}

export function TaskKey({
  workspaceName,
  number,
  decorative = false,
  tokens,
}: {
  workspaceName: string | undefined;
  number: number | undefined;
  decorative?: boolean;
  tokens?: readonly string[] | undefined;
}): React.JSX.Element | null {
  if (workspaceName === undefined || number === undefined) return null;

  return (
    <span
      className="task-key inline-flex shrink-0 items-center whitespace-nowrap tabular-nums"
      data-task-key=""
      aria-hidden={decorative ? true : undefined}
    >
      <Text
        variant={TEXT_VARIANT.CAPTION}
        tone={TEXT_TONE.MUTED}
        font={TEXT_FONT.MONO}
        as={TEXT_ELEMENT.SPAN}
      >
        <Highlighted text={taskKey(workspaceName, number)} tokens={tokens} />
      </Text>
    </span>
  );
}

const PATH_LABEL = "Task path";

export function parentOf(
  task: TaskSummary,
  tasks: readonly TaskSummary[],
): TaskSummary | undefined {
  const parentId = tasks.find((each) => each.id === task.id)?.parentTaskId ?? task.parentTaskId;

  return parentId === undefined ? undefined : tasks.find((each) => each.id === parentId);
}

function useParentCrumb(
  parent: TaskSummary | undefined,
  workspaceName: string,
  onOpen: ((taskId: string) => void) | undefined,
): Crumb | undefined {
  const card = useTaskCard(parent?.id);

  if (parent === undefined) return undefined;
  const key = parent.number === undefined ? undefined : taskKey(workspaceName, parent.number);

  return {
    label: key === undefined ? parent.name : `${key} ${parent.name}`,
    glyph: parent.status === undefined ? undefined : <TaskStatusMark status={parent.status} />,
    hint: parent.name,
    card,
    onPress: onOpen === undefined ? undefined : () => onOpen(parent.id),
  };
}

function keyCrumb(task: TaskSummary, workspaceName: string): Crumb | undefined {
  if (task.number === undefined) return undefined;

  return { label: taskKey(workspaceName, task.number), current: true, fixed: true };
}

function PathLine({
  crumbs,
  room,
  menu,
  note,
}: {
  crumbs: readonly (Crumb | undefined)[];
  room?: React.RefObject<HTMLDivElement | null> | undefined;
  menu?: ReactNode;
  note?: string | undefined;
}): React.JSX.Element | null {
  const drawn = crumbs.filter((crumb) => crumb !== undefined);

  if (drawn.length === 0) return null;

  return (
    <div className="plan-task-path mb-ui-4">
      <div className="relative -ms-breadcrumb-pill-inline flex min-w-0" ref={room}>
        <Breadcrumbs label={PATH_LABEL} crumbs={drawn} />
        {menu}
      </div>
      {note === undefined ? null : (
        <ErrorState
          failure={failureShown({
            surface: FAILURE_SURFACE.REPOSITORY_PIN,
            cause: FAILURE_CONDITION.REFUSED,
            refused: true,
          })}
        >
          {note}
        </ErrorState>
      )}
    </div>
  );
}

function RepositoryPath({
  task,
  door,
  rest,
}: {
  task: TaskSummary;
  door: TaskRepositoryDoor;
  rest: readonly (Crumb | undefined)[];
}): React.JSX.Element | null {
  const menu = useRepositoryMenu({
    value: task.repository,
    chooser: door.chooser,
    onChoose: door.onChoose,
    openRequest: door.openRequest,
    onAsked: door.onAsked,
    align: POPOVER_ALIGN.START,
  });

  const repository: Crumb = {
    label: menu.label,
    glyph: menu.glyph,
    kept: true,
    popup: BREADCRUMB_POPUP.DIALOG,
    expanded: menu.open,
    onPress: menu.press,
  };

  return (
    <PathLine crumbs={[repository, ...rest]} room={menu.room} menu={menu.menu} note={door.note} />
  );
}

function RepositoryAsk({
  task,
  door,
}: {
  task: TaskSummary;
  door: TaskRepositoryDoor;
}): React.JSX.Element {
  const menu = useRepositoryMenu({
    value: task.repository,
    chooser: door.chooser,
    onChoose: door.onChoose,
    openRequest: door.openRequest,
    onAsked: door.onAsked,
    align: POPOVER_ALIGN.START,
  });

  return (
    <div className="plan-task-repository-ask relative" ref={menu.room}>
      {menu.menu}
      {door.note === undefined ? null : (
        <ErrorState
          failure={failureShown({
            surface: FAILURE_SURFACE.REPOSITORY_PIN,
            cause: FAILURE_CONDITION.REFUSED,
            refused: true,
          })}
        >
          {door.note}
        </ErrorState>
      )}
    </div>
  );
}

export function TaskPath({
  task,
  door,
}: {
  task: TaskSummary;
  door: TaskStandingDoor;
}): React.JSX.Element | null {
  const parent = useParentCrumb(
    parentOf(task, door.tasks ?? []),
    door.workspaceName,
    door.onOpenTask,
  );

  const rest = [parent, keyCrumb(task, door.workspaceName)];

  if (door.pathless === true)
    return door.repository === undefined ? null : (
      <RepositoryAsk key={task.id} task={task} door={door.repository} />
    );

  return door.repository === undefined ? (
    <PathLine crumbs={rest} />
  ) : (
    <RepositoryPath key={task.id} task={task} door={door.repository} rest={rest} />
  );
}

function TaskStatusPicker({
  label = "Status",
  status,
  openRequest,
  onPick,
}: {
  label?: string | undefined;
  status: TaskStatus;
  openRequest?: number | undefined;
  onPick: ((status: TaskStatus) => void) | undefined;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      <Picker
        replayUnmasked
        label={label}
        value={status}
        valueLabel={TASK_STATUS_WORDS[status]}
        valueIcon={<TaskStatusMark status={status} />}
        rows={STATUS_ROWS}
        noMatch="No statuses match"
        align={POPOVER_ALIGN.START}
        width={CHIP_WIDTH.AUTO}
        look={CHIP_LOOK.TOOLBAR}
        disabled={onPick === undefined}
        openRequest={openRequest}
        onPick={(id) => {
          const picked = statusOf(id);

          if (picked !== undefined && picked !== status) onPick?.(picked);
        }}
      />
    </ReplayUnmask>
  );
}

export function TaskStandingChips({
  task,
  onSet,
  relations,
  inSight = true,
}: {
  task: TaskRelationSubject;
  onSet: ((standing: TaskStanding) => void | Promise<void>) | undefined;
  relations?: TaskRelationsDoor | undefined;
  inSight?: boolean | undefined;
}): React.JSX.Element | null {
  const { status, priority } = task;
  const standing = status !== undefined && priority !== undefined;
  const [statusAsks, setStatusAsks] = useState(0);
  useAppCommand(
    APP_COMMAND.SET_STATUS,
    onSet !== undefined && standing && inSight
      ? () => setStatusAsks((asks) => asks + 1)
      : undefined,
  );

  const asked =
    relations === undefined ? null : (
      <TaskRelationAsked
        task={task}
        door={relations}
        ask={relations.ask}
        onAsked={relations.onAsked}
      />
    );

  if (status === undefined || priority === undefined) return asked;

  return (
    <div className="plan-task-standing">
      <Inline gap={GAP.TIGHT} className="-ms-chip-lead">
        <TaskStatusPicker
          status={status}
          openRequest={statusAsks}
          onPick={onSet === undefined ? undefined : (picked) => onSet({ status: picked })}
        />
        <ReplayUnmask>
          <Picker
            replayUnmasked
            label="Priority"
            value={priority}
            valueLabel={TASK_PRIORITY_WORDS[priority]}
            valueIcon={<TaskPriorityMark priority={priority} />}
            rows={PRIORITY_ROWS}
            noMatch="No priorities match"
            align={POPOVER_ALIGN.START}
            width={CHIP_WIDTH.AUTO}
            look={CHIP_LOOK.TOOLBAR}
            disabled={onSet === undefined}
            onPick={(id) => {
              const picked = priorityOf(id);

              if (picked !== undefined && picked !== priority) onSet?.({ priority: picked });
            }}
          />
        </ReplayUnmask>
        <ReplayWords unmasked={task.assignee === undefined}>
          <TaskAssigneePicker
            assignee={task.assignee}
            onPick={onSet === undefined ? undefined : (assigneeId) => onSet({ assigneeId })}
          />
        </ReplayWords>
        <ReplayWords unmasked={task.manager === undefined}>
          <TaskManagerPicker
            task={task}
            onPick={onSet === undefined ? undefined : (managerAgentId) => onSet({ managerAgentId })}
          />
        </ReplayWords>
        <FollowingChip task={task} editable={onSet !== undefined} />
        {asked}
      </Inline>
    </div>
  );
}
