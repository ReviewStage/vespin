import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import { CHOOSE_REPOSITORY, repositoryLabel } from "@repo/features/task-list-model";
import type { TaskRelationSubject } from "@repo/features/task-relation-model";
import {
  DESCRIPTION_ACTOR,
  TASK_PRIORITY_ORDER,
  type Task,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  deleteTaskWords,
  renamedTask,
  SETTLED_STATUS,
  settleOffered,
  TASK_REGION,
} from "@repo/features/tasks-model";
import { workspaceKeyName } from "@repo/features/workspace-wire";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  type MenuRow,
  nextRowOrHead,
  STATUS_TONE,
  TIME_LOOK,
  Time,
  useConfirmDialog,
  useMinute,
} from "@repo/ui";
import { accountActor, creatorActor } from "@repo/ui/actor-model";
import { confirmAsked } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { type RefObject, useEffect, useId, useState } from "react";
import { ActorRef } from "../actor-ref.js";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { ANSWER_ACCEPTED, sameAnswer, useConfirmAct } from "../confirm-act.js";
import { useCopyToast } from "../copy-feedback.js";
import { confirmFailure } from "../failure-report.js";
import { useRefusalToast } from "../settings/instant-writes.js";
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
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { lastEditOf } from "../tasks/description-body.js";
import { EditedBy, type EditPlace, editAgentsOf, useEditReader } from "../tasks/edit-ref.js";
import { useFollowerWrites } from "../tasks/following-chip.js";
import { RepositoryMenuPanel } from "../tasks/repository-chip.js";
import { PRIORITY_ROWS } from "../tasks/standing-rows.js";
import { useTaskDelete } from "../tasks/task-delete.js";
import {
  markReadItem,
  type ReadMark,
  renameTaskItem,
  taskLinkDestination,
  taskLinkItems,
  versionHistoryItem,
} from "../tasks/task-menu-items.js";
import { type TaskRelationDoor, taskRelationMenuPanel } from "../tasks/task-relation-menu.js";
import { useRepositoryChooser } from "../tasks/task-repository-menus.js";
import {
  NO_ASSIGNEE,
  NO_MANAGER,
  useAssigneeRows,
  useManagerRows,
} from "../tasks/task-standing.js";
import type { TaskAgentsControl } from "../tasks/use-agents.js";
import { type StandingWrites, useStandingWrites } from "../tasks/use-standing-writes.js";
import { useMarkedUnread, useReadMark } from "../tasks/use-task-looks.js";
import { useTaskMaker } from "../tasks/use-task-origin.js";
import {
  type TaskRelationWrites,
  useTaskRelationWrites,
} from "../tasks/use-task-relation-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useToast } from "../toast.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import {
  type MenuAction,
  type MenuEntry,
  type MenuPage,
  type MenuSubmenu,
  rowMenuGroups,
} from "./action-menu.js";
import { useMoveTaskDialog } from "./move-task-dialog.js";
import { useRowPlace, withRowMoves } from "./row-moves.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { chipSubmenu, keyedStatusSubmenu, STANDING_WORDS } from "./standing-submenus.js";
import { type StandingDoor, taskSubject, useStandingDoor } from "./task-row-parts.js";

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
  writes: TaskRelationWrites,
  task: TaskSummary,
): TaskRelationDoor {
  const workspace = tasks.workspaces.find((each) => each.id === task.workspaceId);

  return {
    workspaceName: workspace === undefined ? "" : workspaceKeyName(workspace),
    workspaceId: task.workspaceId,
    typedNames: tasks.typedNamesNow(),
    onChange: (change) => writes.onSetTaskBlock(task.id, change),
    onSetParent: writes.onSetTaskParent,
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
            relationDoor(tasks, writes, related),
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
          label: task.repository === null ? CHOOSE_REPOSITORY : change.label,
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
    agents: opened === undefined ? undefined : editAgentsOf(opened.agents, undefined),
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

  const deleting = useMutation(useTaskDelete());
  const deleteRefusalToast = useRefusalToast(FAILURE_SURFACE.TASK_DELETE, { taskId });

  const deletionAct = useConfirmAct(
    deleting,
    {
      send: () => deleting.mutateAsync(taskId),
      answered: sameAnswer,
    },
    { answered: (sent) => sent ?? ANSWER_ACCEPTED, said: deleteRefusalToast },
  );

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
      taskActionGroups(tasks, writes, task, taskId, {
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
    unread: useMarkedUnread(task.id),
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
