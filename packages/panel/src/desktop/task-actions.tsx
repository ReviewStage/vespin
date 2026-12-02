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
  readonly onNewRelatedTask: NewTask["onOpenRelated"];
  readonly onCopyDescription: () => void;
  readonly onOpenHistory: TasksControl["onOpenHistory"];
}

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

export function useTaskRowTab(tasks: TasksControl): TaskRowTab {
  return useSteadyDoors(taskRowTab(tasks));
}

export interface OpenedTask {
  readonly task: Task;
  readonly agents: TaskAgentsControl;
}

export function openedTaskOf(
  tasks: Pick<TasksControl, "region" | "agents">,
): OpenedTask | undefined {
  const { region } = tasks;

  return region.kind === TASK_REGION.READY
    ? { task: region.task, agents: tasks.agents }
    : undefined;
}

function openedAs(opened: OpenedTask | undefined, taskId: string): OpenedTask | undefined {
  return opened?.task.id === taskId ? opened : undefined;
}

export function taskOf(
  tasks: Pick<TasksControl, "region" | "agents">,
  rows: Pick<TaskListRows, "task">,
  taskId: string,
): TaskSummary | undefined {
  return rows.task(taskId) ?? openedAs(openedTaskOf(tasks), taskId)?.task;
}

interface PlaceMark {
  key: string;
  item: PanelCommand;
  onSelect: () => void;
}

function pinMark(pins: Pick<PinWrites, "onMarkTask">, task: TaskSummary): PlaceMark {
  const marking = (mark: TaskMark) => () => pins.onMarkTask(task.id, mark);

  return task.pinnedAt === undefined
    ? { key: TASK_MARK.PIN, item: PANEL_COMMAND.PIN_TASK, onSelect: marking(TASK_MARK.PIN) }
    : { key: TASK_MARK.UNPIN, item: PANEL_COMMAND.UNPIN_TASK, onSelect: marking(TASK_MARK.UNPIN) };
}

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

const OPEN_TASK_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.VERSION_HISTORY,
  APP_COMMAND.TOGGLE_READ,
  APP_COMMAND.PIN,
  APP_COMMAND.DELETE,
];

const SIDEBAR_ROW_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.TOGGLE_READ,
  APP_COMMAND.PIN,
  APP_COMMAND.SET_STATUS,
];

interface RowMark {
  readonly key: string;
  readonly label: string;
  readonly icon: React.JSX.Element;
  readonly onSelect: () => void;
  readonly command?: KeyedCommand | undefined;
}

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
  useShortcutTargetOn(row);

  return row;
}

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

export interface StandingChips {
  status: boolean;
  priority: boolean;
  assignee: boolean;
  manager?: boolean;
}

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
    ...(chips?.assignee === true
      ? []
      : [
          {
            ...assigned,
            ...(assigned.icon !== undefined && { icon: <ReplayMask>{assigned.icon}</ReplayMask> }),
            items: assigned.items.map((item, at) =>
              assignees[at]?.id === NO_ASSIGNEE
                ? item
                : { ...item, replayMasked: true, icon: <ReplayMask>{item.icon}</ReplayMask> },
            ),
          },
        ]),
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

function relationDoor(
  tasks: TaskRowTab,
  listed: TaskListCollections["tasks"],
  writes: TaskRelationWrites,
  task: TaskSummary,
): TaskRelationDoor {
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

function TaskRepositoryPanel({
  task,
  writes,
  onBack,
  onClose,
}: {
  task: TaskSummary;
  writes: Pick<TaskRelationWrites, "onSetRepository">;
  onBack: () => void;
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

export const TASK_MENU_LABEL = "Task actions";

export const TASK_MENU_KIND = {
  ROW: "row",
  DOCUMENT: "document",
} as const;

export type TaskMenuKind = (typeof TASK_MENU_KIND)[keyof typeof TASK_MENU_KIND];

const TASK_MENU_GROUPING = {
  DESKTOP: "desktop",
  PHONE_ROW: "phone-row",
} as const;

type TaskMenuGrouping = (typeof TASK_MENU_GROUPING)[keyof typeof TASK_MENU_GROUPING];

const MORE = "More";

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
    subject: ShortcutSubject;
    follow: MenuAction[];
    standing: readonly MenuSubmenu[];
    relationId: string;
    opened: OpenedTask | undefined;
    grouping: TaskMenuGrouping;
  },
): MenuEntry[][] {
  const { opened, subject } = doors;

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

  const move =
    doors.askMove === undefined
      ? []
      : [commandAction(PANEL_COMMAND.MOVE_TO_WORKSPACE, doors.askMove, subject)];

  const remove: MenuAction = {
    ...commandAction(PANEL_COMMAND.DELETE_TASK, doors.askDelete, subject),
    danger: true,
  };

  const filled = (groups: MenuEntry[][]) => groups.filter((group) => group.length > 0);

  if (doors.grouping === TASK_MENU_GROUPING.PHONE_ROW) {
    const more: MenuPage = {
      label: MORE,
      groups: filled([
        [...relate, ...move, repository],
        [...link, ...copy],
        [...versions, ...unparent, ...doors.follow],
      ]),
    };

    return filled([[rename, ...read], [...doors.standing], [more], [remove]]);
  }

  return rowMenuGroups({
    links: [...copy, ...link],
    naming: [rename, ...versions, ...read],
    standing: doors.standing,
    relations: [...relate, ...unparent],
    keeping: [...doors.follow, ...move],
    work: [repository],
    removal: [remove],
  });
}

function TaskMenuFooter({
  tasks,
  task,
  opened,
}: {
  tasks: Pick<TaskRowTab, "me">;
  task: TaskSummary;
  opened: OpenedTask | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const reader = useEditReader({ readerId: tasks.me });
  const account = useAppStateSlice(selectAccount);
  const you = account?.status === ACCOUNT_STATUS.SIGNED_IN ? accountActor(account) : undefined;
  const origin = useTaskMaker(task)?.actor;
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

function deleteQuestion(task: TaskSummary | undefined): DialogQuestion {
  return {
    ...deleteTaskWords(task),
    running: "Deleting",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
  };
}

export function useTaskMenuItems(
  tasks: TaskRowTab,
  taskId: string,
  doors: {
    rename: () => void;
    drawn: boolean;
    unread: boolean;
    row?: ShortcutSubject | undefined;
    chips?: StandingChips | undefined;
    opened: OpenedTask | undefined;
    kind?: TaskMenuKind | undefined;
  },
) {
  const opened = openedAs(doors.opened, taskId);
  const phone = usePhoneRoom();
  const listed = useTaskListCollections().tasks;
  const row = useTaskListRow(listed, taskId);
  const task = row === undefined ? opened?.task : renamedTask(row, tasks.typedNamesNow());
  const markRead = useReadMark();
  const standingWrites = useStandingWrites(tasks.typedNamesNow);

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

  const markDone =
    task !== undefined && settleOffered(task, SETTLED_STATUS.DONE)
      ? () => standingWrites.onSettleTasks([taskId], SETTLED_STATUS.DONE)
      : undefined;

  const moving = useMoveTaskDialog(tasks, task);
  const copy = useCopyToast();
  const subject = doors.row ?? shortcutSubject(SHORTCUT_SUBJECT.TASK, taskId);
  useShortcutTargetOn(subject);
  const place = useRowPlace();
  const standingDoor = useStandingDoor(tasks);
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
      {standingWrites.dialog}
      {standingDoor.dialog}
    </>
  );

  return { deletion, markDone, groups, footer, subject: menuSubject, keysOn: subject, dialog };
}

export type TaskMenuItems = ReturnType<typeof useTaskMenuItems>;

export function TaskActions({
  tasks,
  task,
  onRename,
  hand,
}: {
  tasks: TasksControl;
  task: TaskSummary;
  onRename: () => void;
  hand: React.RefObject<TaskMenuItems | undefined>;
}): React.JSX.Element {
  const actions = useTaskMenuItems(taskRowTab(tasks), task.id, {
    rename: onRename,
    drawn: true,
    unread: useReadMarks().markedUnread(task.id),
    opened: openedTaskOf(tasks),
  });

  hand.current = actions;
  const { deletion } = actions;
  const asking = confirmAsked(deletion.stage);
  useShortcutTarget(shortcutSubject(SHORTCUT_SUBJECT.TASK, task.id), OPEN_TASK_KEYS);
  useAppCommand(APP_COMMAND.DELETE, asking || deletion.busy ? undefined : deletion.ask);
  useAppCommand(APP_COMMAND.MARK_TASK_DONE, actions.markDone);
  useAppCommand(APP_COMMAND.VERSION_HISTORY, () => tasks.onOpenHistory(task.id));

  return actions.dialog;
}

interface RowFaces {
  readonly creator: boolean;
  readonly assignee: boolean;
}

const EVERY_FACE: RowFaces = { creator: true, assignee: true };

function rowFaceOf(
  task: TaskSummary,
  reader: ReturnType<typeof useMemberDirectory>,
  faces: RowFaces,
): AssigneeFace | undefined {
  return faces.assignee ? assigneeFace(task, reader) : undefined;
}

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

export function SidebarTask({
  tasks,
  task: handed,
  marks,
  ...rest
}: SidebarTaskProps): React.JSX.Element {
  const tab = useSteadyDoors(sidebarRowTab(tasks));
  const taskId = handed.id;
  const current = useSidebarOpen((open) => marks.marked(open, taskId, undefined));
  const isOpen = useSidebarOpen((open) => marks.current(open, taskId));
  const opened = useSidebarOpen((open) => openedAs(open.opened, taskId));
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

interface SidebarTaskProps {
  tasks: SidebarTasksControl;
  task: TaskSummary;
  marks: OpenMarks;
  now: number;
  repository?: React.ReactNode;
  faces?: RowFaces;
  depth?: number | undefined;
  nest?: ListRowNest | undefined;
  place?: VirtualRowPlace | undefined;
  fold?: ListRowFold | undefined;
  childCount?: ChildTaskCount | undefined;
  onOpen: () => void;
}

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
  current: boolean;
  open: boolean;
  unread: boolean;
  at: number;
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

  const hold = useCallback((press: HTMLElement | null) => {
    row.current = press;
    item.current = press?.parentElement ?? null;
  }, []);

  const endedByKey = useRefocusAfterEdit(rename.editing, row);
  const [statusAsks, setStatusAsks] = useState(0);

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

  const actions = useTaskMenuItems(tasks, task.id, {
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
