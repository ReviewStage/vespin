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
  FailureNote,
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
import { useWorkspaceManagers } from "./workspace-managers.js";

/**
 * task-standing.tsx -- a task's head over its description: the path to it, then the chips that say and change where it stands, how much it matters, and who is on it.
 *
 * Over the title stands the task's path (`TaskPath`), a caption-size
 * `Breadcrumbs`: its repository, the owner's picture and `owner/name`, or
 * Choose a repository while the task has none, a press that drops the search
 * over every repository the workspace reaches (`repository-chip.tsx`), which
 * ⌘K's Change repository opens the same way; then the task it is a child
 * of, where it has one, by its status mark, key and name, which opens it
 * and hangs its card; then its own key (`ACME-42`), where the reader stands.
 * Under the title stand three chips on one line, each a toolbar's chip,
 * quiet until the pointer is on it or its menu is open, dropping the
 * window's own menu (`picker-row.tsx`): the status, each of the five with
 * its mark, the priority, each with its bars, and the assignee, each member
 * of the workspace by face and name, the reader first, and No assignee on
 * the dashed unassigned mark; then the Manager the task is under, each of
 * the workspace's Managers by face and title, and No Manager on the same
 * dashed mark; then the task's followers (`following-chip.tsx`); then, where the page hands their door, the
 * box the add menu hangs from when the task's menus or ⌘K ask for it
 * (`task-relation-menu.tsx`). The task's sub-tasks and relations stand as
 * groups of their own under the byline (`overview-relations.tsx`). A pick
 * is handed back for the page to send; without a door to send it, as on an
 * archived task, the chips only say. S, pressed while not typing, opens the
 * status chip's menu, as Linear's S does, and a task row's menu lists what
 * each chip lists (`standing-submenus.tsx`). Where its agents run is said
 * on each agent's row instead (`overview-agents.tsx`).
 * A task from a service before statuses has no key and no chips.
 */

/**
 * A task's card's lead, where it stands: its key, its status, its priority,
 * and who is on it, each a Badge of its mark and its words, wrapping where
 * the card is narrow. An Inbox row's card holds it on one line instead.
 */
export const TASK_CARD_STANDING = "task-card-standing flex flex-wrap items-center gap-tight-gap";

/** The status chip's rows, each status by its mark, which a task row's Status submenu lists too. */
export const STATUS_ROWS: readonly MenuRow[] = TASK_STATUS_ORDER.map((status) => ({
  id: status,
  label: TASK_STATUS_WORDS[status],
  icon: <TaskStatusMark status={status} />,
}));

/** The priority chip's rows, each priority by its bars, which a task row's Priority submenu lists too. */
export const PRIORITY_ROWS: readonly MenuRow[] = TASK_PRIORITY_ORDER.map((priority) => ({
  id: priority,
  label: TASK_PRIORITY_WORDS[priority],
  icon: <TaskPriorityMark priority={priority} />,
}));

/** The status a picked row names; none for a row that names no status. */
function statusOf(id: string): TaskStatus | undefined {
  return TASK_STATUS_ORDER.find((status) => status === id);
}

/** The priority a picked row names; none for a row that names no priority. */
function priorityOf(id: string): TaskPriority | undefined {
  return TASK_PRIORITY_ORDER.find((priority) => priority === id);
}

/** The row of the assignee's menu that assigns the task to no one, apart from every account's id. */
export const NO_ASSIGNEE = "no-assignee";

/**
 * The assignee's menu: No assignee, then the workspace's members as every
 * people menu lists them (`memberRows`), each hanging their card; only No assignee while the members
 * are unread. The Tasks page's compact assignee chip drops the same rows.
 */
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

/**
 * The assignee's menu for a task (`assigneeRows`), with the member it is
 * assigned to after them where the members do not name them, as while they
 * are unread, so they still stand checked by the name the task carries: what
 * a row's assignee chip and a task row's Assignee submenu both list.
 */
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

/**
 * The assignee chip: the member the task is assigned to by face and name, or
 * No assignee, dropping the workspace's members (`assigneeRows`); a pick of
 * anyone else is handed to `onPick` by their id, and No assignee as null.
 */
function TaskAssigneePicker({
  assignee,
  onPick,
}: {
  assignee: TaskSummary["assignee"];
  /** Where a pick is sent; without one the chip only says. */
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

/** The row of the Manager's menu that puts the task under no Manager, apart from every agent's id. */
export const NO_MANAGER = "no-manager";

/** No Manager's mark: the dashed mark No assignee wears, its words beside it. */
function NoManagerMark(): React.JSX.Element {
  return <UnassignedMark size={ACTOR_SIZE.INLINE} decorative />;
}

/** A Manager's mark among words: its face, or the Manager's glyph from a service that names none. */
export function ManagerMark({ face }: { face: ManagerFaceValue | undefined }): React.JSX.Element {
  return face === undefined ? (
    <GLYPH.MANAGER />
  ) : (
    <ManagerFace face={face} size={MANAGER_FACE_SIZE.WORDS} />
  );
}

/** A listed Manager as a task names it, by its title, the word Manager until it has one; none from a service that names no face. */
export function managerRefOf(
  agent: Pick<ListedAgent, "id" | "title" | "face">,
): TaskManagerRef | undefined {
  return agent.face === undefined
    ? undefined
    : { agentId: agent.id, name: agent.title ?? MANAGER_WORDS, face: agent.face };
}

/**
 * The Managers a task of `workspaceId` may be put under: the workspace's
 * unarchived Managers, as the sidebar's Managers lists them
 * (`useWorkspaceManagers`), which leaves out a member's Chief of Staff
 * (`workspaceManagersOf`). Note that it reads the live list's agents
 * whatever the window's gates, so it lists none until they land.
 */
export function useManagerChoices(workspaceId: string | undefined): readonly ListedAgent[] {
  return useWorkspaceManagers(workspaceId, true, true).managers ?? [];
}

/**
 * The Manager's menu, as the assignee's lists the members (`assigneeRows`):
 * No Manager, then each Manager offered by its face and title, with the one
 * the task is under after them where they do not list it, as one archived
 * since, so it still stands checked by the name the task carries.
 */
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

/** The Manager's menu for a task (`managerRows`): what its chip, a row's Manager submenu, and ⌘K's Set Manager all list. */
export function useManagerRows(
  workspaceId: string | undefined,
  manager: TaskSummary["manager"],
): readonly MenuRow[] {
  return managerRows(useManagerChoices(workspaceId), manager);
}

/**
 * The Manager chip, beside the assignee's and drawn as it is: the Manager
 * the task is under by its face and name, or No Manager, dropping the
 * workspace's Managers (`managerRows`); a pick of one is handed to `onPick`
 * by its id, and No Manager as null.
 */
function TaskManagerPicker({
  task,
  onPick,
}: {
  task: Pick<TaskSummary, "workspaceId" | "manager">;
  /** Where a pick is sent; without one the chip only says. */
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

/** The repository crumb's doors, as the page hands them: what its menu offers, where a pick is sent, the asks from elsewhere to open its menu, and why the service refused the last pick, said beside it. */
export interface TaskRepositoryDoor {
  readonly chooser: RepositoryChooser;
  readonly onChoose: (repository: string) => void;
  /** Counts the asks from elsewhere to open the menu, ⌘K's Change repository, each opening it. */
  readonly openRequest?: number | undefined;
  /** Hears each ask the crumb opened its menu for, so the page lets it go. */
  readonly onAsked?: ((request: number) => void) | undefined;
  /** Why the service refused the last pick; none once one is kept. */
  readonly note?: string | undefined;
}

/** What the page hands the task's head: its workspace's name, which the keys are drawn from, the door a pick is sent through, none where the task takes no change, the repository crumb's doors, none where the task's repository is not changed from here, and the workspace's tasks, which name its parent. */
export interface TaskStandingDoor {
  readonly workspaceName: string;
  /** Settles once the service has answered, where the page waits on it. */
  readonly onSet?: ((standing: TaskStanding) => void | Promise<void>) | undefined;
  readonly repository?: TaskRepositoryDoor | undefined;
  /** The workspace's tasks, which name the task's parent in its path; none where it is not named. */
  readonly tasks?: readonly TaskSummary[] | undefined;
  /** Opens a task, as a press on the parent's crumb does; none where it opens nothing. */
  readonly onOpenTask?: ((taskId: string) => void) | undefined;
  /** The add menu's door, and the ask from the task's menus or ⌘K to open it; none where no relation is added here. */
  readonly relations?: TaskRelationsDoor | undefined;
  /** Whether the description is in sight, which S's ask waits on, so it never opens a menu behind another tab; in sight where unsaid. */
  readonly inSight?: boolean | undefined;
  /** Whether the path over the title is left out, as on a phone, whose bar names the path and whose ⋯ offers its repository and its parent; drawn where unsaid. */
  readonly pathless?: boolean | undefined;
}

/**
 * A task's key, “ACME-42”, as every place in the window draws it: the task's
 * page over its title, its hover card and an Inbox row's card at the head,
 * the Tasks list's row, the board's card, and ⌘K's row, where the words
 * typed that found it are marked in it. Plain caption-size words in the
 * muted ink, monospace with even figures, never a chip, and never shrunk by
 * what stands beside it, so a chip there gives way instead. Nothing for a
 * task from a service before keys, or where the window holds no such
 * workspace.
 */
export function TaskKey({
  workspaceName,
  number,
  decorative = false,
  tokens,
}: {
  workspaceName: string | undefined;
  number: number | undefined;
  /** Hidden from a screen reader, where the row says the key in words of its own. */
  decorative?: boolean;
  /** The words a search typed, marked where the key holds them. */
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

/** What the path is named for a reader moving between landmarks. */
const PATH_LABEL = "Task path";

/**
 * The task the open one is a child of, as the workspace's tasks list it: by
 * the open task's own row's parent where the list holds it, else by the
 * plan's; none for a task at the top, or one whose parent the list does not
 * hold yet.
 */
export function parentOf(
  task: TaskSummary,
  tasks: readonly TaskSummary[],
): TaskSummary | undefined {
  const parentId = tasks.find((each) => each.id === task.id)?.parentTaskId ?? task.parentTaskId;

  return parentId === undefined ? undefined : tasks.find((each) => each.id === parentId);
}

/** The parent's crumb: its status mark, then its key and name, which opens it and hangs its card. */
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

/** The key's crumb, where the reader stands, kept whole however narrow the path; none for a task from a service before keys. */
function keyCrumb(task: TaskSummary, workspaceName: string): Crumb | undefined {
  if (task.number === undefined) return undefined;

  return { label: taskKey(workspaceName, task.number), current: true, fixed: true };
}

/** The path's line: its crumbs, the menu a crumb drops hung from the line's own box, and the refusal of the last pick under it. */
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

  // Note that the menu hangs from the line rather than from its crumb, because the path clips what stands inside it,
  // and that the line is pulled back by a crumb's inset, so its first mark stands on the title's edge.
  return (
    <div className="plan-task-path mb-ui-4">
      <div className="relative -ms-breadcrumb-pill-inline flex min-w-0" ref={room}>
        <Breadcrumbs label={PATH_LABEL} crumbs={drawn} />
        {menu}
      </div>
      {note === undefined ? null : (
        <FailureNote
          failure={failureShown({
            surface: FAILURE_SURFACE.REPOSITORY_PIN,
            cause: FAILURE_CONDITION.REFUSED,
            refused: true,
          })}
        >
          {note}
        </FailureNote>
      )}
    </div>
  );
}

/** The path led by the task's repository, a press that drops its menu (`useRepositoryMenu`) under the path, as ⌘K's Change repository does. */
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

  // Note that the crumb is kept, because words that name the repository must not be folded away, yet it may still be cut short, so a long name never pushes the key out of the path.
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

/**
 * Where a page with no path (`pathless`) answers an ask for the repository's
 * menu, as ⌘K's Change repository makes: no crumb, only the box the menu
 * hangs from at the head of the description, and the refusal of the last pick.
 */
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
        <FailureNote
          failure={failureShown({
            surface: FAILURE_SURFACE.REPOSITORY_PIN,
            cause: FAILURE_CONDITION.REFUSED,
            refused: true,
          })}
        >
          {door.note}
        </FailureNote>
      )}
    </div>
  );
}

/**
 * The task's path over its title: its repository's crumb where the page
 * hands the repository's doors, its parent's where it has one, and its own
 * key, current; nothing where none of them stands, or where the page says
 * it is `pathless`.
 */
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
    // Keyed by the task, so another task starts the crumb's menu afresh and the same task keeps it.
    <RepositoryPath key={task.id} task={task} door={door.repository} rest={rest} />
  );
}

/**
 * A status chip dropping the five statuses, each with its mark, the one
 * `status` names checked; a pick other than it is handed to `onPick`.
 */
function TaskStatusPicker({
  label = "Status",
  status,
  openRequest,
  onPick,
}: {
  /** The chip's name for a reader; the task page's own where none is named. */
  label?: string | undefined;
  status: TaskStatus;
  /** Counts the S key's asks to open the menu, each opening it. */
  openRequest?: number | undefined;
  /** Where a pick is sent; without one the chip only says. */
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

/**
 * The task's status, priority, assignee, and Manager chips on one line under its
 * title, each a toolbar's chip, then the box the add menu hangs from, where
 * the page hands its door. A task from a service before statuses draws no
 * chips, and still that box.
 */
export function TaskStandingChips({
  task,
  onSet,
  relations,
  inSight = true,
}: {
  task: TaskRelationSubject;
  /** Where a pick is sent, settling once the service has answered where the page waits on it; without one the chips only say. */
  onSet: ((standing: TaskStanding) => void | Promise<void>) | undefined;
  /** The add menu's door; without it the menu hangs nowhere here. */
  relations?: TaskRelationsDoor | undefined;
  /** Whether the description is in sight, which S waits on, so it never opens a menu behind another tab. */
  inSight?: boolean | undefined;
}): React.JSX.Element | null {
  const { status, priority } = task;
  const standing = status !== undefined && priority !== undefined;
  // S opens the status chip's menu while the chip is in sight and takes a pick, each press counted so it opens it again.
  const [statusAsks, setStatusAsks] = useState(0);
  useAppCommand(
    APP_COMMAND.SET_STATUS,
    onSet !== undefined && standing && inSight
      ? () => setStatusAsks((asks) => asks + 1)
      : undefined,
  );

  // The box the add menu hangs from, standing with or without the chips, so the task's menus and ⌘K open it on any task.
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
      {/* Note that the line is pulled back by a chip's inset, so the status's mark stands on the title's edge. */}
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
        {/* Note that the chip names the assignee where there is one, so it shows only while it says No assignee. */}
        <ReplayWords unmasked={task.assignee === undefined}>
          <TaskAssigneePicker
            assignee={task.assignee}
            onPick={onSet === undefined ? undefined : (assigneeId) => onSet({ assigneeId })}
          />
        </ReplayWords>
        {/* Note that the chip names the Manager where there is one, so it shows only while it says No Manager. */}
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
