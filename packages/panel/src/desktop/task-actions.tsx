import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import {
  type ChildTaskCount,
  repositoryLabel,
  TASK_ORDER,
  taskFinished,
  taskTime,
} from "@repo/features/task-list-model";
import type { TaskRelationSubject } from "@repo/features/task-relation-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import {
  DESCRIPTION_ACTOR,
  TASK_BOUNDS,
  TASK_PRIORITY_ORDER,
  type Task,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  deleteTaskWords,
  RENAME_FAILED_NOTE,
  renamedTask,
  renamedTasks,
  SETTLED_STATUS,
  settleOffered,
  sidebarTasks,
  TASK_MARK,
  TASK_REGION,
  type TaskMark,
} from "@repo/features/tasks-model";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  BLOCKED_WORDS,
  BlockedMark,
  BUTTON_SIZE,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  IconButton,
  InlineEdit,
  LIST_DENSITY,
  LIST_ROW_ACTIONS,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  ListRow,
  type ListRowFold,
  type ListRowNest,
  type MenuRow,
  nextRowOrHead,
  OneLine,
  ProgressCount,
  RowHint,
  RowHintOptions,
  STATUS_TONE,
  TIME_LOOK,
  Time,
  Tooltip,
  useConfirmDialog,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import { type AssigneeFace, accountActor, assigneeFace, creatorActor } from "@repo/ui/actor-model";
import { confirmAsked } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useMutation } from "@tanstack/react-query";
import {
  memo,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActorRef, AssigneeFaceHeard, AssigneeFaceMark } from "../actor-ref.js";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import {
  COMMAND_PLACE,
  commandAction,
  commandWords,
  PANEL_COMMAND,
  type PanelCommand,
} from "../command-items.js";
import { useDescriptionDrafted } from "../composer-drafts.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { useCopyToast } from "../copy-feedback.js";
import { leftMark } from "../draft-mark.js";
import { confirmFailure } from "../failure-report.js";
import { useMemberDirectory } from "../member-directory.js";
import { renameWrite } from "../rename-write.js";
import {
  placedSubject,
  SHORTCUT_PLACE,
  SHORTCUT_SUBJECT,
  type ShortcutSubject,
  shortcutSubject,
  useShortcutTarget,
  useShortcutTargetOn,
} from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoors } from "../steady-door.js";
import {
  type TaskListRows,
  useNamedTask,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { lastEditOf } from "../tasks/description-body.js";
import { EditedBy, type EditPlace, useEditReader } from "../tasks/edit-ref.js";
import { useTaskSendFailed } from "../tasks/failed-lines.js";
import { useFollowerWrites } from "../tasks/following-chip.js";
import { CHOOSE_LABEL, RepositoryMenuPanel } from "../tasks/repository-chip.js";
import { PlanGlyph } from "../tasks/tab-look.js";
import { useTaskDelete } from "../tasks/task-delete.js";
import {
  markReadItem,
  openTaskInTab,
  type ReadMark,
  renameTaskItem,
  taskLinkDestination,
  taskLinkItems,
  versionHistoryItem,
} from "../tasks/task-menu-items.js";
import { type TaskRelationDoor, taskRelationMenuPanel } from "../tasks/task-relation-menu.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import { useRepositoryChooser } from "../tasks/task-repository-menus.js";
import {
  NO_ASSIGNEE,
  NO_MANAGER,
  PRIORITY_ROWS,
  useAssigneeRows,
  useManagerRows,
} from "../tasks/task-standing.js";
import type { TaskAgentsControl } from "../tasks/use-agents.js";
import type { NewTask } from "../tasks/use-new-task.js";
import { type PinWrites, usePinWrites } from "../tasks/use-pin-writes.js";
import { type StandingWrites, useStandingWrites } from "../tasks/use-standing-writes.js";
import { useReadMark, useReadMarks } from "../tasks/use-task-looks.js";
import { useTaskMaker } from "../tasks/use-task-origin.js";
import {
  type TaskRelationWrites,
  useTaskRelationWrites,
} from "../tasks/use-task-relation-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import {
  actingCommand,
  type MenuAction,
  type MenuEntry,
  type MenuPage,
  type MenuSubmenu,
  rowMenu,
  rowMenuGroups,
} from "./action-menu.js";
import { useMoveTaskDialog } from "./move-task-dialog.js";
import { useRowPlace, withRowMoves } from "./row-moves.js";
import { type OpenMarks, type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";
import { MOVE_TO, moveToSectionEntry, useSectionDialogs } from "./sidebar-sections.js";
import { chipSubmenu, keyedStatusSubmenu, STANDING_WORDS } from "./standing-submenus.js";
import {
  SIDEBAR_ROW_REPOSITORY,
  SIDEBAR_ROW_TIME,
  TaskRowStatus,
  taskCardOf,
} from "./task-card.js";
import { type StandingDoor, taskSubject, useStandingDoor } from "./task-row-parts.js";
import { ChosenTasksContext, chosenRowMenu } from "./tasks-selection.js";
import { useRefusalHeard } from "./use-refusal-heard.js";

/**
 * task-actions.tsx -- one task's menu, built once (`taskActionGroups`) for every door that offers it: the task's topbar, from a right-click on its name, and a row of the task, in the sidebar, the Tasks list, the Board, and the Recent list, from its ⋯, a right-click, and the menu key.
 *
 * Every door draws the same items in the one order every menu of the
 * window keeps, Copy, then name and read, then organize, then open
 * elsewhere, and Delete last and alone, so a task in a list can be acted on
 * without being opened first, and the open task's topbar and its sidebar row
 * offer the one menu. Status, Priority, and Assignee stand as submenus
 * listing what the chips list (`standing-submenus.tsx`), as Linear's
 * right-click has them, but for those whose chips a list row or a Board
 * card draws beside them (`StandingChips`). Copy description stands only on
 * the open task's menu, since it copies the open description. The menu is
 * the window's own (`action-menu.tsx`), so every door draws it the same
 * way and Permanently delete can be drawn red.
 * Each item is worded, marked, and keyed as the window's one list has it
 * (`command-items.tsx`), as ⌘K offers the same command; the open task's menu
 * prints the chords of Copy description, Version history, and Permanently delete, which act on the open task, and another task's prints
 * none, as a tab's menu prints its chords for the chosen tab alone. U and P,
 * which act on the focused sidebar row and otherwise on the open task, print
 * on the open task's menu and on a sidebar row's, and S, which opens Status
 * on the focused row and otherwise the plan's status chip, prints on a sidebar
 * row's Status. Copy link prints ⇧⌘C where
 * the chord copies the same link (`copy-link-item.tsx`).
 *
 * Copy link copies the plan's address on vespin.dev, as the ⋯
 * beside the description's title does (`task-menu-items.tsx`). Mark as unread
 * draws the task's row in the unread weight until it next opens, and turns
 * to Mark as read on a task already unread. Rename edits the
 * name where the door draws it: the sidebar's row turns into a field, and
 * the Plan tab's ⋯ puts the caret in the description's own title. Version history
 * opens the description's versions over the whole window, opening the task first
 * where it is not the open one, the one item that moves it. New sub-task
 * opens New task's card for a child of the task, in its workspace and
 * repository (`new-task-composer.tsx`). Task relation hangs the add menu
 * beside the menu as its panel (`task-relation-menu.tsx`), as New task's +
 * does, so a task is related where its menu was opened, never opened
 * first, and Remove parent takes it out from under its
 * parent at once, with Undo. Pin moves the
 * task in the sidebar at once and is undone from the same menu. A pick in
 * Status sets the task there, said in a toast whose Undo puts back the
 * status it stood at, asking nothing, since no status stops an agent; a
 * pick in Priority or Assignee sets it as the row's chips do. A sidebar row
 * also offers Pin and Mark done as buttons at its end on hover, Mark done
 * running what Status's Done runs.
 * Move to workspace opens a dialog listing the account's other workspaces
 * and what the move does (`move-task-dialog.tsx`), offered on a task the
 * reader started. Move to section, beside Pin while the account
 * has sections on, puts the task in one of the reader's own sections, a new
 * one, or none (`sidebar-sections.tsx`).
 * Permanently delete cannot be undone, so choosing it asks first in a dialog
 * over the window that names the task and offers Mark done as the way to
 * keep it, whichever door it was chosen from. Under the items, pressed by nothing,
 * the menu says who created the task and who last edited it, and when.
 */

/**
 * What a task's row and its menu read of the tab (`TasksControl`), wherever
 * the row stands: the values that move seldom, and the tab's doors. Note
 * that the tab's tasks, which a delivery moves for any one of them, are read
 * through `tasksNow` where they are used rather than handed over, so a row
 * that holds while what it is handed does (`memo`) holds as another task
 * moves, and that the compiler refuses a read of anything else.
 */
export interface TaskRowTab
  extends Pick<
    TasksControl,
    | "shown"
    | "signedIn"
    | "me"
    | "workspaces"
    | "typedNamesNow"
    | "onChangeRepository"
    | "onMoveTask"
    | "moveTask"
  > {
  /** New task related to a task, as the add menu's New task asks (`NewTask`'s `onOpenRelated`). */
  readonly onNewRelatedTask: NewTask["onOpenRelated"];
  /** Copies the open description, as Copy description does. */
  readonly onCopyDescription: () => void;
  readonly onOpenHistory: TasksControl["onOpenHistory"];
}

/** What a task's row reads of `tasks`. */
export function taskRowTab(tasks: SidebarTasksControl): TaskRowTab {
  return {
    shown: tasks.shown,
    signedIn: tasks.signedIn,
    me: tasks.me,
    workspaces: tasks.workspaces,
    typedNamesNow: tasks.typedNamesNow,
    onNewRelatedTask: tasks.newTask.onOpenRelated,
    onChangeRepository: tasks.onChangeRepository,
    onMoveTask: tasks.onMoveTask,
    moveTask: tasks.moveTask,
    onCopyDescription: tasks.copy.onPress,
    onOpenHistory: tasks.onOpenHistory,
  };
}

/**
 * What a page's rows read of `tasks` (`taskRowTab`), handed back as the one
 * handed back last while it says the same (`useSteadyDoors`), so a row held
 * while what it is handed does (`memo`) draws again only as something it
 * reads moves.
 */
export function useTaskRowTab(tasks: TasksControl): TaskRowTab {
  return useSteadyDoors(taskRowTab(tasks));
}

/**
 * The task the window has open, as a row of it reads it: its document, and
 * its agents, which name who last edited it. A page hands it only to the
 * open task's row, so a save of the open description draws that row alone.
 */
export interface OpenedTask {
  readonly task: Task;
  readonly agents: TaskAgentsControl;
}

/** The task `tasks` has open and its agents; none while no document is drawn. */
export function openedTaskOf(
  tasks: Pick<TasksControl, "region" | "agents">,
): OpenedTask | undefined {
  const { region } = tasks;

  return region.kind === TASK_REGION.READY
    ? { task: region.task, agents: tasks.agents }
    : undefined;
}

/** The open task where it is `taskId`; none for any other. */
function openedAs(opened: OpenedTask | undefined, taskId: string): OpenedTask | undefined {
  return opened?.task.id === taskId ? opened : undefined;
}

/** A task as the list (`rows`) or the open document holds it; nothing for a task neither holds. */
export function taskOf(
  tasks: Pick<TasksControl, "region" | "agents">,
  rows: Pick<TaskListRows, "task">,
  taskId: string,
): TaskSummary | undefined {
  return rows.task(taskId) ?? openedAs(openedTaskOf(tasks), taskId)?.task;
}

/** One way a task can be moved in the sidebar or settled, as a sidebar row's buttons offer it: the list's command and what it does to this task. */
interface PlaceMark {
  key: string;
  item: PanelCommand;
  onSelect: () => void;
}

/** Pin, offered as whichever way the task is not yet: the reader's own pin of the task, which the Plan tab's menu offers as the tab's. */
function pinMark(pins: Pick<PinWrites, "onMarkTask">, task: TaskSummary): PlaceMark {
  const marking = (mark: TaskMark) => () => pins.onMarkTask(task.id, mark);

  return task.pinnedAt === undefined
    ? { key: TASK_MARK.PIN, item: PANEL_COMMAND.PIN_TASK, onSelect: marking(TASK_MARK.PIN) }
    : { key: TASK_MARK.UNPIN, item: PANEL_COMMAND.UNPIN_TASK, onSelect: marking(TASK_MARK.UNPIN) };
}

/** Pin, offered as whichever way the task is not yet, and Mark done, offered on a task not yet done. */
function placeMarks(
  standing: Pick<StandingWrites, "onSettleTasks">,
  pins: Pick<PinWrites, "onMarkTask">,
  task: TaskSummary,
): PlaceMark[] {
  const pin = pinMark(pins, task);

  const done: PlaceMark = {
    key: SETTLED_STATUS.DONE,
    item: PANEL_COMMAND.MARK_TASK_DONE,
    onSelect: () => standing.onSettleTasks([task.id], SETTLED_STATUS.DONE),
  };

  return settleOffered(task, SETTLED_STATUS.DONE) ? [pin, done] : [pin];
}

/** Pin or Unpin as the menu's item, printing P where the key pins `subject`; nothing for a task neither the list nor the document holds. */
function pinAction(
  pins: Pick<PinWrites, "onMarkTask">,
  task: TaskSummary | undefined,
  subject: ShortcutSubject,
): MenuAction[] {
  if (task === undefined) return [];
  const { item, onSelect } = pinMark(pins, task);

  return [commandAction(item, onSelect, subject)];
}

/**
 * Follow or Unfollow, offered as whichever way the reader does not stand
 * yet, as the Following chip's foot offers it, while the task carries its
 * followers; Unfollow dimmed for the assignee, who follows while assigned.
 */
function followAction(
  task: TaskSummary | undefined,
  readerId: string | undefined,
  following: { readonly follow: () => void; readonly unfollow: () => void },
): MenuAction[] {
  if (task?.followers === undefined || readerId === undefined) return [];
  const reader = task.followers.find((each) => each.userId === readerId);

  if (reader === undefined) {
    return [{ label: FOLLOWING_WORDS.FOLLOW, icon: <GLYPH.SHOW />, onSelect: following.follow }];
  }

  return [
    {
      label: FOLLOWING_WORDS.UNFOLLOW,
      icon: <GLYPH.HIDE />,
      onSelect: following.unfollow,
      ...(reader.assignee ? { disabled: true, detail: FOLLOWING_WORDS.ASSIGNEE_STAYS } : undefined),
    },
  ];
}

/** The keys the open task's page offers on it, which every menu of the open task prints. */
const OPEN_TASK_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.VERSION_HISTORY,
  APP_COMMAND.TOGGLE_READ,
  APP_COMMAND.PIN,
  APP_COMMAND.DELETE,
];

/** The keys a sidebar row offers on its thing while it has the keyboard, which its own menu prints, since the menu hands the keyboard back to the row as it closes. */
const SIDEBAR_ROW_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.TOGGLE_READ,
  APP_COMMAND.PIN,
  APP_COMMAND.SET_STATUS,
];

/** One of a sidebar row's buttons at its end: what it says and runs, and the chord its tooltip names, where it has one. */
interface RowMark {
  readonly key: string;
  readonly label: string;
  readonly icon: React.JSX.Element;
  readonly onSelect: () => void;
  readonly command?: KeyedCommand | undefined;
}

/**
 * A sidebar row's buttons at its end, standing in the time's place while
 * the row is hovered or reached from the keyboard: a task's row draws its
 * Pin and Mark done here. They are the row's siblings
 * rather than inside it, so a press on one opens nothing, but part of the
 * row to its card, which stands while the pointer is on them and goes as
 * one is pressed (`RowHint`).
 */
function RowMarks({
  marks,
  disabled = false,
}: {
  marks: readonly RowMark[];
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <>
      {marks.map(({ key, label, icon, onSelect, command }) => (
        <Tooltip key={key} label={label} {...(command === undefined ? undefined : { command })}>
          <IconButton
            icon={icon}
            label={label}
            size={BUTTON_SIZE.COMPACT}
            disabled={disabled}
            onClick={onSelect}
          />
        </Tooltip>
      ))}
    </>
  );
}

/** Whether the keyboard's focus is inside `element`'s box, followed as it comes and goes. */
function useFocusWithin(element: RefObject<HTMLElement | null>): boolean {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const box = element.current;

    if (box === null) return;
    const follow = () => setFocused(box.contains(document.activeElement));
    box.addEventListener("focusin", follow);
    box.addEventListener("focusout", follow);

    return () => {
      box.removeEventListener("focusin", follow);
      box.removeEventListener("focusout", follow);
    };
  }, [element]);

  return focused;
}

/**
 * U, P, and S on a sidebar row: offered while the keyboard is on the row,
 * each answering over what the open thing offers (`useAppCommand`'s `over`),
 * so the letter marks, pins, or opens the Status of the row focused rather
 * than the task or agent open; U none where the row has no read mark to
 * toggle, as an agent's, Pin none where the row offers none, as an
 * archived agent's, and S none where it has no Status, as an agent's.
 * Answers `subject` as the row draws it, which its menu acts on and the
 * keys reach (`SHORTCUT_PLACE.SIDEBAR_ROW`), so the row's menu prints them.
 */
export function useFocusedRowKeys(
  item: RefObject<HTMLElement | null>,
  subject: ShortcutSubject,
  onToggleRead: (() => void) | undefined,
  onTogglePin: (() => void) | undefined,
  onOpenStatus?: (() => void) | undefined,
): ShortcutSubject {
  const focused = useFocusWithin(item);
  useAppCommand(APP_COMMAND.TOGGLE_READ, focused ? onToggleRead : undefined, FOCUSED_OFFER);
  useAppCommand(APP_COMMAND.PIN, focused ? onTogglePin : undefined, FOCUSED_OFFER);
  useAppCommand(APP_COMMAND.SET_STATUS, focused ? onOpenStatus : undefined, FOCUSED_OFFER);
  const row = placedSubject(subject, SHORTCUT_PLACE.SIDEBAR_ROW);
  useShortcutTarget(row, SIDEBAR_ROW_KEYS);
  // Note that the row builds its menu on its draw, so it is drawn again once its own keys stand.
  useShortcutTargetOn(row);

  return row;
}

/**
 * Pin and Mark done at a task's sidebar row's end (`RowMarks`), Mark done
 * as a check where Archive's box stood. Rested on, the row hangs the task's
 * card beside it (`task-card.tsx`): its name in full, its repository, and
 * its agents and pull requests, read from the list's row. Pin runs what its
 * menu item runs and Mark done what Status's Done runs, and only the open
 * task's Pin names P, because the key pins the open task rather than the row
 * under the pointer.
 */
function SidebarTaskMarks({
  tasks,
  task,
  disabled,
}: {
  tasks: Pick<TasksControl, "typedNamesNow">;
  task: TaskSummary;
  disabled: boolean;
}): React.JSX.Element {
  const subject = shortcutSubject(SHORTCUT_SUBJECT.TASK, task.id);
  const pins = usePinWrites(tasks.typedNamesNow);
  const standing = useStandingWrites(tasks.typedNamesNow);

  const marks = placeMarks(standing, pins, task).map(
    ({ key, item, onSelect }): RowMark => ({
      key,
      label: commandWords(item, COMMAND_PLACE.MENU),
      icon: item.icon,
      onSelect,
      command: actingCommand({ command: item.command, subject }),
    }),
  );

  return (
    <>
      <RowMarks marks={marks} disabled={disabled} />
      {standing.dialog}
    </>
  );
}

/** Which standing chips a row draws beside its name: a Tasks list row's and a Board card's, as their properties show them. */
export interface StandingChips {
  status: boolean;
  priority: boolean;
  assignee: boolean;
  /** Whether the row draws the Manager's chip; none where it never does. */
  manager?: boolean;
}

/**
 * A row's Status, Priority, Assignee, and Manager submenus, each listing what the
 * plan's chip lists, the value standing checked: Status set as Mark done
 * sets it, with Undo, and Priority, Assignee, and Manager as the row's chips set them.
 * None for a task from a service before statuses, which draws no chips.
 * Note that a submenu whose chip the row already draws is left out, because
 * the chip beside the name sets the same value one press away.
 */
function standingSubmenus(
  standing: Pick<StandingWrites, "onSettleTasks">,
  task: TaskSummary,
  assignees: readonly MenuRow[],
  managers: readonly MenuRow[],
  setStanding: StandingDoor["set"],
  subject: ShortcutSubject,
  chips: StandingChips | undefined,
): MenuSubmenu[] {
  const { status, priority } = task;

  if (status === undefined || priority === undefined) return [];

  const pickPriority = (id: string) => {
    const picked = TASK_PRIORITY_ORDER.find((each) => each === id);

    if (picked !== undefined) setStanding(task, { priority: picked });
  };

  const pickAssignee = (id: string) =>
    setStanding(task, { assigneeId: id === NO_ASSIGNEE ? null : id });

  const assigned = chipSubmenu(
    STANDING_WORDS.ASSIGNEE,
    assignees,
    task.assignee?.userId ?? NO_ASSIGNEE,
    pickAssignee,
  );

  const pickManager = (id: string) =>
    setStanding(task, { managerAgentId: id === NO_MANAGER ? null : id });

  const managed = chipSubmenu(
    STANDING_WORDS.MANAGER,
    managers,
    task.manager?.agentId ?? NO_MANAGER,
    pickManager,
  );

  return [
    ...(chips?.status === true ? [] : [keyedStatusSubmenu(standing, task.id, status, subject)]),
    ...(chips?.priority === true
      ? []
      : [chipSubmenu(STANDING_WORDS.PRIORITY, PRIORITY_ROWS, priority, pickPriority)]),
    // Note that the members a task may be assigned are named by their own names, kept masked in a screen recording.
    ...(chips?.assignee === true
      ? []
      : [
          {
            ...assigned,
            // Note that a member's face draws their initial as words, so the glyph is masked with the name.
            ...(assigned.icon !== undefined && { icon: <ReplayMask>{assigned.icon}</ReplayMask> }),
            items: assigned.items.map((item, at) =>
              assignees[at]?.id === NO_ASSIGNEE
                ? item
                : { ...item, replayMasked: true, icon: <ReplayMask>{item.icon}</ReplayMask> },
            ),
          },
        ]),
    // Note that a Manager is named by the title a member gave it, kept masked in a screen recording.
    ...(chips?.manager === true
      ? []
      : [
          {
            ...managed,
            items: managed.items.map((item, at) =>
              managers[at]?.id === NO_MANAGER ? item : { ...item, replayMasked: true },
            ),
          },
        ]),
  ];
}

/**
 * What Task relation reads and sends through for `task`, from any row of it:
 * its own workspace's name and tasks, and the task list's doors, which act
 * on the task by its id whether or not it is the one open.
 */
function relationDoor(
  tasks: TaskRowTab,
  listed: TaskListCollections["tasks"],
  writes: TaskRelationWrites,
  task: TaskSummary,
): TaskRelationDoor {
  // Note that the workspace's tasks are read as the panel opens, in the sidebar's order: the pinned first, then the rest newest started first, as the host lists them.
  const ofWorkspace = listed.toArray
    .filter((each) => each.workspaceId === task.workspaceId)
    .sort((one, other) => other.createdAt - one.createdAt || (other.id < one.id ? -1 : 1));

  const { pinned, rest } = sidebarTasks(renamedTasks(ofWorkspace, tasks.typedNamesNow()));

  return {
    workspaceName: tasks.workspaces.find((each) => each.id === task.workspaceId)?.name ?? "",
    tasks: [...pinned, ...rest],
    onChange: (change) => writes.onSetTaskBlock(task.id, change),
    onSetParent: writes.onSetTaskParent,
    onNewTask: (kind) => tasks.onNewRelatedTask(task.id, kind),
  };
}

/**
 * Change repository beside its item, the repository chip's own search
 * (`RepositoryMenuPanel`) over the repositories the task's workspace
 * reaches, its repository checked; a pick gives the task that repository
 * where it stands, without opening it, and a refusal says why in a toast,
 * since the menu that asked has closed.
 */
function TaskRepositoryPanel({
  task,
  writes,
  onBack,
  onClose,
}: {
  task: TaskSummary;
  writes: Pick<TaskRelationWrites, "onSetRepository">;
  /** Goes back to Change repository, the menu standing. */
  onBack: () => void;
  /** Closes the whole menu. */
  onClose: () => void;
}): React.JSX.Element {
  const chooser = useRepositoryChooser(task.workspaceId);
  const toast = useToast();

  const choose = (repository: string) => {
    if (repository === task.repository) return;
    void writes.onSetRepository(task.id, repository).then((note) => {
      if (note === undefined) return;
      toast({
        words: note,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.REPOSITORY_PIN,
          cause: FAILURE_CONDITION.REFUSED,
          refused: true,
          about: { taskId: task.id },
        },
      });
    });
  };

  return (
    <RepositoryMenuPanel
      value={task.repository}
      chooser={chooser}
      onChoose={choose}
      onBack={onBack}
      onClose={onClose}
    />
  );
}

/** What the task's menu is named, wherever a right-click on what names the task opens it. */
export const TASK_MENU_LABEL = "Task actions";

/** What a task's menu is of: a row of a list, or the task itself, its page's ⋯ and its crumb's. */
export const TASK_MENU_KIND = {
  ROW: "row",
  DOCUMENT: "document",
} as const;

export type TaskMenuKind = (typeof TASK_MENU_KIND)[keyof typeof TASK_MENU_KIND];

/** How a task's menu is grouped: as the desktop groups it, or as the iOS app's long press groups a row's (`taskActionGroups`). */
const TASK_MENU_GROUPING = {
  DESKTOP: "desktop",
  PHONE_ROW: "phone-row",
} as const;

type TaskMenuGrouping = (typeof TASK_MENU_GROUPING)[keyof typeof TASK_MENU_GROUPING];

/** What the page a phone's row menu gathers its less used acts on is called, as the iOS app's long press calls it. */
const MORE = "More";

/** What a task's one Move to names the move out of its workspace, at the foot of its sections. */
const ANOTHER_WORKSPACE = "Another workspace";

/**
 * A task's one Move to: its sections, New section, and Remove from section,
 * then Another workspace where the task may leave its workspace, so the
 * menu holds one way to move it rather than two. Where the task stands in no
 * section's menu, Move to workspace stands alone.
 */
function moveToEntries(
  section: MenuEntry | undefined,
  askMove: (() => void) | undefined,
  subject: ShortcutSubject,
): MenuEntry[] {
  if (section === undefined || !("items" in section)) {
    const lone =
      askMove === undefined
        ? []
        : [commandAction(PANEL_COMMAND.MOVE_TO_WORKSPACE, askMove, subject)];

    return [...(section === undefined ? [] : [section]), ...lone];
  }

  const another: MenuAction[] =
    askMove === undefined
      ? []
      : [{ label: ANOTHER_WORKSPACE, icon: <GLYPH.MOVE />, onSelect: askMove }];

  return [{ ...section, label: MOVE_TO, items: [...section.items, ...another] }];
}

/**
 * One task's actions in the groups a rule divides, offering only those that
 * apply to it now, the same from every door: Copy description, on the open
 * task alone, since Copy formats the document drawn, Copy link, and Open
 * in new tab under it where the window opens tabs; then
 * Rename, Version history, and Mark as unread or read; then Status,
 * Priority, and Assignee; then Task relation, the add menu as the menu's
 * panel, and Remove parent where the task has one, New sub-task being the
 * add menu's and ⌘K's; then Pin, Follow or Unfollow, Move to section, and Move to workspace where the task
 * may be moved; then Change repository, which says Choose a
 * repository on a task with none. Permanently delete is last and alone.
 * Each item prints its chord where the chord acts on `subject`, the task
 * as the menu draws it (`shortcut-target.ts`): the open task's, and a
 * sidebar row's U, P, and S.
 *
 * A row's menu on a phone (`TASK_MENU_GROUPING.PHONE_ROW`) is grouped as the
 * iOS app's long press groups it, the acts a finger reaches for first on
 * its first page: Rename and Mark as read; then Status, Priority, and
 * Assignee; then Pin, and More, a page holding the rest (Task relation,
 * Move to, and Change repository; Copy link and its kin; Version history,
 * Remove parent, and Follow or Unfollow); then Permanently delete. It
 * offers every act the desktop's does, so a long press hides none.
 */
function taskActionGroups(
  tasks: TaskRowTab,
  listed: TaskListCollections["tasks"],
  writes: TaskRelationWrites,
  task: TaskSummary | undefined,
  taskId: string,
  doors: {
    rename: () => void;
    askDelete: () => void;
    askMove: (() => void) | undefined;
    copy: (words: string, label: string) => void;
    read: ReadMark;
    /** The task as the menu draws it, which its items' chords must act on to be printed. */
    subject: ShortcutSubject;
    /** Move to section, where the account keeps sections and the task may stand in one. */
    section: MenuEntry | undefined;
    /** The task's pin, which Pin and Unpin ask. */
    pins: Pick<PinWrites, "onMarkTask">;
    /** Follow or Unfollow, offered beside Pin. */
    follow: MenuAction[];
    /** Status, Priority, and Assignee as a row's submenus, where the task has them; none for a task from a service before statuses. */
    standing: readonly MenuSubmenu[];
    /** The id Task relation's search stands under while its panel is drawn. */
    relationId: string;
    /** The open task, where it is this one. */
    opened: OpenedTask | undefined;
    /** How the menu is grouped: a phone's row's as the iOS app's long press groups it. */
    grouping: TaskMenuGrouping;
  },
): MenuEntry[][] {
  const { opened, subject } = doors;

  // Note that Copy description copies the description drawn, so only the open task offers it.
  const copy: MenuAction[] =
    opened !== undefined
      ? [commandAction(PANEL_COMMAND.COPY_DESCRIPTION, tasks.onCopyDescription, subject)]
      : [];

  const link: MenuAction[] =
    task === undefined
      ? []
      : taskLinkItems(doors.copy, task, taskLinkDestination(tasks.workspaces, task));

  const read: MenuAction[] = task === undefined ? [] : [markReadItem(doors.read, subject)];
  const rename = renameTaskItem(doors.rename);
  // Note that the open task relates as the document holds it, whose blocks the list's row does not carry.
  const related: TaskRelationSubject | undefined = opened?.task ?? task;

  const relate: MenuEntry[] =
    related === undefined
      ? []
      : [
          taskRelationMenuPanel(doors.relationId, related, () =>
            relationDoor(tasks, listed, writes, related),
          ),
        ];

  const unparent: MenuAction[] =
    task?.parentTaskId === undefined
      ? []
      : [
          commandAction(
            PANEL_COMMAND.REMOVE_PARENT,
            () => writes.onRemoveTaskParent(taskId),
            subject,
          ),
        ];

  const versions: MenuAction[] = [versionHistoryItem(() => tasks.onOpenHistory(taskId), subject)];

  const change = commandAction(
    PANEL_COMMAND.CHANGE_REPOSITORY,
    () => tasks.onChangeRepository(taskId),
    subject,
  );

  // Note that a task the list holds picks its repository in a submenu, where it stands, and that both menus name the pick a task with no repository still needs, as the plan's path does.
  const repository: MenuEntry =
    task === undefined
      ? change
      : {
          label: task.repository === null ? CHOOSE_LABEL : change.label,
          icon: <GLYPH.REPOSITORY />,
          panel: ({ back, close }) => (
            <TaskRepositoryPanel task={task} writes={writes} onBack={back} onClose={close} />
          ),
        };

  const move = moveToEntries(doors.section, doors.askMove, subject);

  const remove: MenuAction = {
    ...commandAction(PANEL_COMMAND.DELETE_TASK, doors.askDelete, subject),
    danger: true,
  };

  const pin = pinAction(doors.pins, task, subject);
  const filled = (groups: MenuEntry[][]) => groups.filter((group) => group.length > 0);

  if (doors.grouping === TASK_MENU_GROUPING.PHONE_ROW) {
    // Note that More wears no glyph, since the ⋯ is a thing's own button's alone (`MoreButton`).
    const more: MenuPage = {
      label: MORE,
      groups: filled([
        [...relate, ...move, repository],
        [...link, ...copy],
        [...versions, ...unparent, ...doors.follow],
      ]),
    };

    return filled([[rename, ...read], [...doors.standing], [...pin, more], [remove]]);
  }

  return rowMenuGroups({
    links: [...copy, ...link],
    naming: [rename, ...versions, ...read],
    standing: doors.standing,
    relations: [...relate, ...unparent],
    keeping: [...pin, ...doors.follow, ...move],
    work: [repository],
    removal: [remove],
  });
}

/**
 * The menu's quiet foot, as Notion, Linear, and Google Docs end a document's
 * menu: "Created by [Charles] Charles Pan · 3d ago" and "Last edited by
 * [you] you · 2h ago", each person on their face hanging their card. The
 * last editor is named only for the task the window has open, whose newest
 * revision it holds, as its "Edited by" line names them; another task is
 * said only by when it was last saved, and one nobody has saved since it
 * started says only who created it. Nothing here is a press: the menu's
 * items are.
 */
function TaskMenuFooter({
  tasks,
  task,
  opened,
}: {
  tasks: Pick<TaskRowTab, "me">;
  task: TaskSummary;
  /** The open task, where it is this one, whose newest revision names its last editor. */
  opened: OpenedTask | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const reader = useEditReader({ readerId: tasks.me });
  const account = useAppStateSlice(selectAccount);
  const you = account?.status === ACCOUNT_STATUS.SIGNED_IN ? accountActor(account) : undefined;
  const origin = useTaskMaker(task)?.actor;
  // Note that the open task's last editor is its description's, so another task is said only by when it last changed.
  const edit = opened === undefined ? undefined : lastEditOf(opened.task);

  const place: EditPlace = {
    reader,
    sections: opened?.task.sectionEdits ?? [],
    agents: opened === undefined ? undefined : { control: opened.agents, onOpen: undefined },
  };

  const named = edit !== undefined && edit.actor !== DESCRIPTION_ACTOR.EARLIER;

  return (
    <>
      <p className="task-menu-note actor-line m-0 flex-wrap overflow-clip [overflow-clip-margin:var(--ui-focus-ring-room)]">
        <ReplayUnmask>
          {"Created by "}
          {origin === undefined ? null : (
            <>
              <ReplayMask>
                <ActorRef actor={origin} />
              </ReplayMask>
              {" for "}
            </>
          )}
          <ReplayMask>
            <ActorRef actor={creatorActor(task, reader, you)} sentence />
          </ReplayMask>
          {" · "}
          <Time at={task.createdAt} now={now} look={TIME_LOOK.AGO} />
        </ReplayUnmask>
      </p>
      {edit === undefined && task.updatedAt <= task.createdAt ? null : (
        <p className="task-menu-note actor-line m-0 flex-wrap overflow-clip [overflow-clip-margin:var(--ui-focus-ring-room)]">
          <ReplayUnmask>
            {named ? "Last edited by " : "Last edited"}
            {edit === undefined ? null : (
              <ReplayMask>
                <EditedBy edit={edit} place={place} sentence />
              </ReplayMask>
            )}
            {" · "}
            <Time at={edit?.at ?? task.updatedAt} now={now} look={TIME_LOOK.AGO} />
          </ReplayUnmask>
        </p>
      )}
    </>
  );
}

/**
 * The question Permanently delete asks of a task. Deleting a task removes its
 * description and clears the conversation its transcript is read from, which
 * nothing in the app brings back, so a task not yet done or canceled is
 * pointed at Mark done, which keeps all of it.
 */
function deleteQuestion(task: TaskSummary | undefined): DialogQuestion {
  return {
    ...deleteTaskWords(task),
    running: "Deleting",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
  };
}

/**
 * One task's menu items and its delete question, held for whichever door
 * offers them: the sidebar's row, whose `ListRow` draws the menu itself, a
 * Tasks list row and a Board card, which draw it through `useRowMenu`, and
 * the open task's page, whose Plan tab draws the document menu from its ⋯
 * and its right-click through the tab's doors (`strip-tabs.tsx`'s
 * `DocumentMenu`) and whose phone's header draws it on its Plan view
 * (`task-pane-switcher.tsx`). Neither the items nor the
 * question outlive the tab going off screen, and the question does not
 * outlive the task: each is taken down in the render that finds it gone, so
 * neither is left standing over another surface, over a task deleted
 * elsewhere, or waiting for the next time the panel opens.
 */
export function useTaskMenuItems(
  tasks: TaskRowTab,
  taskId: string,
  name: string,
  doors: {
    rename: () => void;
    drawn: boolean;
    unread: boolean;
    /** The task as a sidebar row draws it, whose keys its menu prints (`useFocusedRowKeys`); the task's own elsewhere. */
    row?: ShortcutSubject | undefined;
    /** The standing chips a row draws, whose submenus its menu leaves out; none on a sidebar row, which draws none. */
    chips?: StandingChips | undefined;
    /** The task the window has open (`openedTaskOf`), which the items read only where it is this one. */
    opened: OpenedTask | undefined;
    /** What the menu is of, which a phone groups as the iOS app's long press does where it is a row's; a document's unless said. */
    kind?: TaskMenuKind | undefined;
  },
) {
  const opened = openedAs(doors.opened, taskId);
  const phone = usePhoneRoom();
  const listed = useTaskListCollections().tasks;
  const row = useTaskListRow(listed, taskId);
  // Note that the list's row is drawn again as it moves, its name read as it is being typed, and the open document stands in for a task the list holds not.
  const task = row === undefined ? opened?.task : renamedTask(row, tasks.typedNamesNow());
  const markRead = useReadMark();
  const standingWrites = useStandingWrites(tasks.typedNamesNow);

  // Note that a delete asked is drawn at once, which may take the row the question stands on with it.
  const heard = useRefusalHeard(task !== undefined && tasks.shown, {
    surface: FAILURE_SURFACE.TASK_DELETE,
    about: { taskId },
  });

  const deleting = useMutation(useTaskDelete());

  const deletionAct = useConfirmAct(deleting, {
    send: () => deleting.mutateAsync(taskId).then(heard),
    answered: sameAnswer,
  });

  const deletion = useConfirmDialog(
    { subject: task !== undefined, surfaceOpen: tasks.shown },
    deletionAct,
    confirmFailure(FAILURE_SURFACE.TASK_DELETE, { taskId }),
  );

  // Mark done as the chord runs it: on a task not already done, and nothing otherwise.
  const markDone =
    task !== undefined && settleOffered(task, SETTLED_STATUS.DONE)
      ? () => standingWrites.onSettleTasks([taskId], SETTLED_STATUS.DONE)
      : undefined;

  const moving = useMoveTaskDialog(tasks, task);
  const copy = useCopyToast();
  const subject = doors.row ?? shortcutSubject(SHORTCUT_SUBJECT.TASK, taskId);
  // Note that the menu is built on the row's draw, so the row is drawn again as the keys acting on its task change.
  useShortcutTargetOn(subject);
  // The place the row stands in a list that reorders, which the menu moves it from under a finger; none for the toolbar's ⋯.
  const place = useRowPlace();
  const sections = useSectionDialogs(tasks, tasks.shown && doors.drawn);

  const section =
    task !== undefined
      ? moveToSectionEntry({ taskId: task.id }, task.workspaceId, sections, name)
      : undefined;

  const standingDoor = useStandingDoor(tasks);
  const pins = usePinWrites(tasks.typedNamesNow);
  const relationId = useId();
  const writes = useTaskRelationWrites();
  const assignees = useAssigneeRows(task?.assignee);
  const managers = useManagerRows(task?.workspaceId, task?.manager);
  const follow = followAction(task, tasks.me, useFollowerWrites(taskId));

  const standing =
    task !== undefined
      ? standingSubmenus(
          standingWrites,
          task,
          assignees,
          managers,
          standingDoor.set,
          subject,
          doors.chips,
        )
      : [];

  const groups = (): readonly (readonly MenuEntry[])[] => [
    ...withRowMoves(
      taskActionGroups(tasks, listed, writes, task, taskId, {
        rename: doors.rename,
        askDelete: deletion.ask,
        askMove: moving.ask,
        copy,
        subject,
        section,
        pins,
        follow,
        standing,
        relationId,
        opened,
        grouping:
          phone && doors.kind === TASK_MENU_KIND.ROW
            ? TASK_MENU_GROUPING.PHONE_ROW
            : TASK_MENU_GROUPING.DESKTOP,
        read: {
          unread: doors.unread,
          onMark: (unread) => {
            if (task !== undefined) markRead(task, unread);
          },
        },
      }),
      place,
    ),
  ];

  const footer =
    task === undefined ? undefined : <TaskMenuFooter tasks={tasks} task={task} opened={opened} />;

  const menuSubject =
    task === undefined
      ? undefined
      : taskSubject(
          task,
          task.repository === null ? undefined : repositoryLabel(task.repository, []),
          undefined,
        );

  const dialog = (
    <>
      <ConfirmDialog
        open
        confirm={deletion}
        question={deleteQuestion(task)}
        restoreTo={nextRowOrHead}
      />
      {moving.dialog}
      {sections.dialog}
      {standingWrites.dialog}
      {standingDoor.dialog}
    </>
  );

  return { deletion, markDone, groups, footer, subject: menuSubject, keysOn: subject, dialog };
}

/** One task's menu items, its delete question, and the dialogs its items open, as `useTaskMenuItems` answers them. */
export type TaskMenuItems = ReturnType<typeof useTaskMenuItems>;

/**
 * The open task's document menu and the questions its items ask, held on
 * the task's page on every tab of the task, whichever tab is chosen and
 * whether or not the panel shows the plan, and keyed by the task, so a
 * question asked of one task never stands over the next. It offers the open
 * task's Mark done, Version history, and Permanently delete commands, so
 * each runs exactly as its menu item would: Permanently delete still asks
 * first, and a task already done has no Mark done to offer. A focused
 * agent's pane offers its own Permanently delete over the task's
 * (`main-tabs.tsx`). The items are handed up through
 * `hand`, read as the Plan tab's ⋯ and right-click and a phone's header
 * draw them (`useTaskMenuItems`), and the newest stand there from the draw
 * that made them.
 */
export function TaskActions({
  tasks,
  task,
  onRename,
  hand,
}: {
  tasks: TasksControl;
  task: TaskSummary;
  /** Puts the caret in the description's own title, or opens a phone's head as the task's name field. */
  onRename: () => void;
  /** Where the items are handed up, for the menus that draw them. */
  hand: React.RefObject<TaskMenuItems | undefined>;
}): React.JSX.Element {
  // Note that the open plan is unread only by a mark by hand, since its saves are seen as they land.
  const actions = useTaskMenuItems(taskRowTab(tasks), task.id, task.name, {
    rename: onRename,
    drawn: true,
    unread: useReadMarks().markedUnread(task.id),
    opened: openedTaskOf(tasks),
  });

  hand.current = actions;
  const { deletion } = actions;
  const asking = confirmAsked(deletion.stage);
  // The open task is what its keys act on, wherever a menu of it is drawn, and so every such menu prints them.
  useShortcutTarget(shortcutSubject(SHORTCUT_SUBJECT.TASK, task.id), OPEN_TASK_KEYS);
  useAppCommand(APP_COMMAND.DELETE, asking || deletion.busy ? undefined : deletion.ask);
  useAppCommand(APP_COMMAND.MARK_TASK_DONE, actions.markDone);
  useAppCommand(APP_COMMAND.VERSION_HISTORY, () => tasks.onOpenHistory(task.id));

  return actions.dialog;
}

/**
 * Which faces a row may wear: its creator's, which a list holding one
 * creator's tasks or grouped by creator already says, and only an agent's
 * row with no task wears; and its assignee's, which a list holding the
 * tasks assigned to one member or grouped by assignee already says.
 */
export interface RowFaces {
  readonly creator: boolean;
  readonly assignee: boolean;
}

/** Every face a row may wear, as a list naming nobody draws it. */
const EVERY_FACE: RowFaces = { creator: true, assignee: true };

/** The face a task's row wears (`assigneeFace`), nothing where `faces` keeps the assignee off the row, the list saying it already. */
function rowFaceOf(
  task: TaskSummary,
  reader: ReturnType<typeof useMemberDirectory>,
  faces: RowFaces,
): AssigneeFace | undefined {
  return faces.assignee ? assigneeFace(task, reader) : undefined;
}

/**
 * A task's card as its sidebar row hangs it (`taskCardOf`). Note that it is
 * a component of its own, so what the card reads is worked out only once
 * the card is drawn, never on a render of the row.
 */
function SidebarTaskCard({
  tasks,
  task,
  now,
}: {
  tasks: SidebarRowTab;
  task: TaskSummary;
  now: number;
}): React.JSX.Element {
  return taskCardOf(tasks, task, now);
}

/**
 * A task in the sidebar, pinned or listed alike: led by its glyph
 * (`PlanGlyph`), its status's mark or the document where its service gives
 * it none, whose status the press says after the name, as a List row's does,
 * since the mark is decoration to a screen reader; its name, in the
 * body's weight unless the task is unread, and at the row's end its
 * trailing run: a pencil while a draft waits in one of its boxes and it is
 * not the plan open, whose boxes show their own words, or the failed mark
 * in its place while a message sent to one of its agents was not delivered
 * (`draft-mark.tsx`); a stop sign while a task it waits on is still open
 * (`BlockedMark`), which the press says after the status; how many of its
 * sub-tasks are finished; one mark for an agent at work, one failed, or a
 * pull request (`task-card.tsx`); the face of who is on it (`rowFaceOf`,
 * drawn as `AssigneeFaceMark`): its assignee's, where someone other than
 * the reader is assigned, read against the members of the directory around
 * the list, or the dashed unassigned mark where no one is, a task assigned
 * to the reader wearing none; and how long ago it was last updated. A task
 * done or canceled stands back (`muted`). Its repository, its owner's
 * picture and its name, muted, where the list hands one (in one run). Its
 * time is the one the list's order chooses. Pin
 * and Mark done stand in place of all of it while the row is hovered or
 * reached from the keyboard.
 * A press opens it, and a middle-click opens it in a tab of its own where
 * the window opens tabs, as on a link, a ⌘-click still choosing it; its actions are one menu opened alike by the row's ⋯,
 * a right-click, a long press, and the menu key (`ListRow`'s `menu`). A
 * finger's row draws neither its ⋯ nor Pin and Mark done, as a phone's
 * Inbox row draws no ⋯, so its name keeps the room and its time runs to the
 * row's edge: a long press opens its menu, which offers Pin and Status's
 * Done, and the menu key on the row still does. Where the sidebar
 * chooses rows, it is chosen as a Mac's sidebar list chooses one, by ⌘-click,
 * ⇧-click, X, and ⌘A, filled and with no box, and chosen among several its
 * menu acts on every task chosen (`ChosenTasksContext`). Renamed,
 * the row is its name's field until the edit ends, and a key that ends it
 * hands focus back to the row.
 *
 */
export function SidebarTask({
  tasks,
  task: handed,
  marks,
  ...rest
}: SidebarTaskProps): React.JSX.Element {
  const tab = useSteadyDoors(sidebarRowTab(tasks));
  const taskId = handed.id;
  // Note that the row reads its own marks of the task opening, so an open draws the rows it moves and not the sidebar (`sidebar-open.tsx`).
  const current = useSidebarOpen((open) => marks.marked(open, taskId, undefined));
  const isOpen = useSidebarOpen((open) => marks.current(open, taskId));
  const opened = useSidebarOpen((open) => openedAs(open.opened, taskId));
  // Note that the row hears its own task, so a delivery moving it alone draws this row and not the sidebar (`useListedPart`); the task handed stands until the collection holds it.
  const task = useNamedTask(taskId, tasks.typedNames) ?? handed;
  const unread = useSidebarOpen((open) => marks.unread(open, task));

  return (
    <SidebarTaskRow
      {...useSteadyDoors(rest)}
      task={task}
      current={current}
      open={isOpen}
      unread={unread}
      at={taskTime(task, TASK_ORDER.UPDATED)}
      tasks={tab}
      opened={opened}
    />
  );
}

/**
 * What a sidebar row and its card read of the tab (`TasksControl`). Note
 * that the row is handed this rather than the tab, because the tab is made
 * afresh on every delivery, an agent's state or a Mac's moving it, and a
 * row handed it whole drew again, every row of the sidebar, for each.
 */
interface SidebarRowTab
  extends TaskRowTab,
    Pick<TasksControl, "onPointTask" | "onShowAgent" | "onSelect" | "typedNames"> {
  readonly agents: Pick<TasksControl["agents"], "models">;
}

function sidebarRowTab(tasks: SidebarTasksControl): SidebarRowTab {
  return {
    ...taskRowTab(tasks),
    onPointTask: tasks.onPointTask,
    onShowAgent: tasks.onShowAgent,
    onSelect: tasks.onSelect,
    typedNames: tasks.typedNames,
    agents: { models: tasks.agents.models },
  };
}

/** What a sidebar task row is handed (`SidebarTask`). */
interface SidebarTaskProps {
  tasks: SidebarTasksControl;
  task: TaskSummary;
  /** How the row reads its marks of the task opening (`sidebar-open.tsx`): whether it is the row marked, the plan open, and unread. */
  marks: OpenMarks;
  /** The time the row's last update is counted back from. */
  now: number;
  /** The repository the row names, its owner's picture and its name, muted before its time, where the list hands one. */
  repository?: React.ReactNode;
  /** Which faces the row may wear (`rowFaceOf`): a filter by assignee says the one it names instead. */
  faces?: RowFaces;
  /** How deep the row stands nested under its parent tasks: at the top unless said. */
  depth?: number | undefined;
  /** Where the row stands among its siblings, in a list that nests rows, which a reader hears with its level; none in a list that nests none. */
  nest?: ListRowNest | undefined;
  /** Where it stands in a run drawing only the rows near the view (`VirtualRows`); none where its list draws every row. */
  place?: VirtualRowPlace | undefined;
  /** The child tasks nested under the row, which it folds; none where the list holds none. */
  fold?: ListRowFold | undefined;
  /** How many of the task's child tasks are finished, of all of them, said before its time; none where it has none. */
  childCount?: ChildTaskCount | undefined;
  onOpen: () => void;
}

/**
 * The row `SidebarTask` draws, drawn again only when what it is handed
 * changed. Note that it holds, because the sidebar draws every row anew
 * whenever anything in it changes, a group folded or the pointer coming
 * over it, and each row's menu and marks cost enough that a list of a
 * hundred tasks drawn whole drops the frames a fold's motion plays in.
 */
const SidebarTaskRow = memo(function SidebarTaskRow({
  tasks,
  opened,
  task,
  current,
  open,
  unread,
  now,
  at,
  repository,
  faces = EVERY_FACE,
  depth,
  nest,
  place,
  fold,
  childCount,
  onOpen,
}: Omit<SidebarTaskProps, "tasks" | "marks"> & {
  tasks: SidebarRowTab;
  /** Whether this is the row the sidebar marks for the task the work column is showing. */
  current: boolean;
  /** Whether the plan is open in the window, so its drafts are in reach and unmarked; a row the sidebar does not mark may be, as one opened from a pin. */
  open: boolean;
  /** Whether the task was saved since the developer last looked at it on this Mac. */
  unread: boolean;
  /** The time the row shows: the later of its own update and its agents' last settled activity (`taskTime`). */
  at: number;
  /** The open task where this row is it (`openedTaskOf`); none on every other row, so a save of the open document draws its row alone. */
  opened: OpenedTask | undefined;
}): React.JSX.Element {
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const pins = usePinWrites(tasks.typedNamesNow);
  const rename = useInlineRename(task.id, renameWrite(renaming, TASK_RENAME_TERMS));
  useAnnounceShown(ANNOUNCE.ALERT, rename.refused ? RENAME_FAILED_NOTE : "");
  const markRead = useReadMark();
  const coarse = useCoarsePointer();
  const worn = rowFaceOf(task, useMemberDirectory(), faces);
  const chosen = useContext(ChosenTasksContext)(task.id);
  const drafted = useDescriptionDrafted(task.id) && !open;
  const sendFailed = useTaskSendFailed(task.id) && !open;
  const row = useRef<HTMLElement | null>(null);
  const item = useRef<HTMLElement | null>(null);

  // Note that the row's item is its press's parent, whose keys it hears while focused.
  const hold = useCallback((press: HTMLElement | null) => {
    row.current = press;
    item.current = press?.parentElement ?? null;
  }, []);

  const endedByKey = useRefocusAfterEdit(rename.editing, row);
  // S opens the row's menu on its Status, each press counted so it opens it again.
  const [statusAsks, setStatusAsks] = useState(0);

  // Note that a row chosen among several opens the selection's Status, which every chosen task has.
  const statusDrawn =
    chosen !== undefined || (task.status !== undefined && task.priority !== undefined);

  const statusAsked = { count: statusAsks, submenu: STANDING_WORDS.STATUS };

  const rowSubject = useFocusedRowKeys(
    item,
    shortcutSubject(SHORTCUT_SUBJECT.TASK, task.id),
    () => markRead(task, !unread),
    () => pins.onMarkTask(task.id, task.pinnedAt === undefined ? TASK_MARK.PIN : TASK_MARK.UNPIN),
    statusDrawn ? () => setStatusAsks((asks) => asks + 1) : undefined,
  );

  const actions = useTaskMenuItems(tasks, task.id, task.name, {
    rename: rename.begin,
    drawn: true,
    kind: TASK_MENU_KIND.ROW,
    unread,
    row: rowSubject,
    opened,
  });

  const card = useMemo(
    () => <SidebarTaskCard tasks={tasks} task={task} now={now} />,
    [tasks, task, now],
  );

  return (
    <>
      <RowHintOptions card={card}>
        <ListRow
          ref={hold}
          density={LIST_DENSITY.DENSE}
          ink={LIST_ROW_INK.SIDEBAR}
          leading={<PlanGlyph status={task.status} />}
          title={
            rename.editing ? (
              <InlineEdit
                value={rename.asked ?? task.name}
                label="Task name"
                maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
                editing
                onEnd={(edit) => {
                  endedByKey(edit.byKey);
                  rename.end(edit.value);
                }}
              />
            ) : (
              <>
                <OneLine words={task.name}>
                  <ReplayMask>{task.name}</ReplayMask>
                </OneLine>
                {task.status === undefined ? null : (
                  <VisuallyHidden>, {TASK_STATUS_WORDS[task.status]}</VisuallyHidden>
                )}
                {task.blocked === true ? <VisuallyHidden>, {BLOCKED_WORDS}</VisuallyHidden> : null}
                {unread ? <VisuallyHidden>(unread)</VisuallyHidden> : null}
                {worn === undefined ? null : (
                  <ReplayMask>
                    <AssigneeFaceHeard face={worn} />
                  </ReplayMask>
                )}
              </>
            )
          }
          description={rename.refused ? <span>{RENAME_FAILED_NOTE}</span> : undefined}
          meta={
            rename.editing ? null : (
              <span className={SIDEBAR_ROW_TIME}>
                {repository === undefined ? null : (
                  <span className={SIDEBAR_ROW_REPOSITORY}>
                    <ReplayMask>{repository}</ReplayMask>
                  </span>
                )}
                {leftMark(sendFailed, drafted)}
                {task.blocked === true ? <BlockedMark aria-hidden="true" /> : null}
                {childCount === undefined ? null : (
                  <ProgressCount
                    done={childCount.finished}
                    total={childCount.total}
                    label={`${childCount.finished} of ${childCount.total} sub-tasks finished`}
                  />
                )}
                <TaskRowStatus task={task} />
                {worn === undefined ? null : <AssigneeFaceMark face={worn} heard={false} />}
                <Time at={at} now={now} hint={false} />
              </span>
            )
          }
          current={current ? LIST_ROW_CURRENT.PAGE : undefined}
          unread={unread}
          muted={taskFinished(task)}
          disabled={actions.deletion.busy}
          hint={rename.editing ? undefined : { Hint: RowHint, label: task.name }}
          onPress={rename.editing ? undefined : onOpen}
          // Note that the open task's row reads nothing ahead, but still calls off a rest begun on another row.
          onPoint={(over) => tasks.onPointTask(over && !current ? task.id : undefined)}
          onOpenInTab={openTaskInTab(tasks.workspaces, task)}
          selectKey={task.id}
          menu={
            rename.editing
              ? undefined
              : chosen === undefined
                ? {
                    ...rowMenu("Task", actions.groups(), tasks.shown, true),
                    footer: actions.footer,
                    openRequest: statusAsked,
                  }
                : { ...chosenRowMenu("Task", chosen, tasks.shown), openRequest: statusAsked }
          }
          more={!coarse}
          depth={depth}
          nest={nest}
          place={place}
          fold={fold}
          actionsAt={LIST_ROW_ACTIONS.HOVER}
          actions={
            rename.editing || coarse ? null : (
              <SidebarTaskMarks tasks={tasks} task={task} disabled={actions.deletion.busy} />
            )
          }
        />
      </RowHintOptions>
      {actions.dialog}
    </>
  );
});
