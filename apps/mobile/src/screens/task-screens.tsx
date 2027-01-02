import { agentAtWork, offersStop, usageHoldOf } from "@repo/features/agent-status";
import { AGENT_KIND, AGENT_MACHINE, type ListedAgent } from "@repo/features/agent-wire";
import {
  PRODUCT_PICTURE_KIND,
  PRODUCT_STANDING_FIELD,
  PRODUCT_SURFACE,
} from "@repo/features/analytics";
import { descriptionHead } from "@repo/features/description-blocks";
import { commentRowLines } from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { VERSION_HISTORY_WORDS } from "@repo/features/description-history-words";
import { COPY_DESCRIPTION, descriptionMarkdown } from "@repo/features/description-markdown";
import { GLYPH_STATE, shownGlyphState } from "@repo/features/glyph-state";
import {
  ADD_TASK,
  HOME_RUN,
  type HomeGroups,
  type HomeRun,
  homeGroups,
  homePinnedGroup,
  homeRunManagers,
  homeRunsCount,
  UNREAD_HEAD,
} from "@repo/features/home-groups-model";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import {
  INBOX_LINE,
  INBOX_READ_MARK,
  MARK_ALL_READ,
  threadsWaitingWords,
} from "@repo/features/inbox-list-model";
import {
  IOS_CATCH_UP_ROUTE,
  IOS_NEW_AGENT_ROUTE,
  IOS_TAB,
  iosAgentRoute,
  iosAppRouteOf,
} from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { taskActivity } from "@repo/features/ios-system-activity";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  linkWorkspaceStep,
  readLink,
  taskLinkStep,
  taskNumberOf,
} from "@repo/features/link-grammar";
import {
  heldListShows,
  LIST_READ,
  LIST_SHOWS,
  type ListShows,
} from "@repo/features/list-read-model";
import { managerLockWords } from "@repo/features/manager-members-view";
import { managerCardCounts } from "@repo/features/manager-overview-model";
import { agentName, modelLabel, providerOf } from "@repo/features/model-label";
import { ORIGIN_ROOT, taskRequesterOf } from "@repo/features/origin-trail-model";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { pullRequestMarkLabel } from "@repo/features/pull-request-model";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import { withAskStatus } from "@repo/features/status-ask-model";
import { SURFACE_KIND } from "@repo/features/surface-open";
import {
  agentLastMovedAt,
  agentRunsOnWords,
  agentTree,
  type StartedAgentsStanding,
  TASK_AGENTS_STATUS,
} from "@repo/features/task-agents-model";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import { subTaskCount, subTasksOf, taskFinished } from "@repo/features/task-list-model";
import { TASK_MOVE_WORDS } from "@repo/features/task-move-model";
import {
  CHANGE_RELATION,
  REMOVE_PARENT,
  REMOVE_RELATION,
  TASK_RELATION_MENU,
  TASK_RELATION_ORDER,
  TASK_RELATION_VERBS,
} from "@repo/features/task-relation-model";
import type { TaskSection } from "@repo/features/task-section-wire";
import {
  MOVE_TO_SECTION,
  NEW_SECTION,
  REMOVE_FROM_SECTION,
  SECTION_ICON_ACT,
} from "@repo/features/task-sections-model";
import {
  NO_ASSIGNEE_WORDS,
  TASK_RELATION_WORDS,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import {
  TASK_ROW_FACE,
  TASK_TREE_GROUP,
  type TaskRowFace,
  type TaskTree,
  type TaskTreeGroup,
  taskRowLook,
  visibleTaskRows,
} from "@repo/features/task-tree-model";
import {
  TASK_BOUNDS,
  TASK_PRIORITY_ORDER,
  TASK_RELATION_KIND,
  TASK_STATUS,
  TASK_STATUS_ORDER,
  type TaskRelationKind,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import { deleteAgentWords, type StopAgentsWords } from "@repo/features/tasks-model";
import { provenanceText } from "@repo/features/time-format";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import {
  CHIEF_OF_STAFF_WORDS,
  countWords,
  loadingWords,
  NO_RESULTS_HINT,
  noneYetWords,
  noResultsForWords,
  noSelectionWords,
  readFailedWords,
  TERM,
  VERB,
} from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { isChiefOfStaff, managerChatUnread } from "@repo/features/workspace-managers-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  AddRow,
  AgentRow,
  type AgentTreeNest,
  agentPreview,
  askForName,
  askForWords,
  BAR_TITLE,
  type BarAction,
  type BarMenu,
  type BarMenuEntry,
  BUTTON_LOOK,
  BUZZ,
  buzz,
  ChipPullRequestsProvider,
  type ColumnBar,
  ConfirmAsk,
  type DocumentComments,
  DocumentField,
  EmptyState,
  FabricListSection,
  FabricRowForEach,
  FabricRowList,
  type Face,
  FailedReadRow,
  FieldRow,
  fabricQuickAddRows,
  GLYPH,
  type Glyph,
  glyphIcon,
  glyphSymbol,
  HostedPage,
  KIND_BADGE,
  LEAD_COLUMN,
  LINK_ROW_LOOK,
  LINK_ROW_TONE,
  LIST_LOOK,
  LinkRow,
  type ListLook,
  ListRow,
  ListSection,
  type LongPressGroup,
  MentionDock,
  MentionFoot,
  type MenuChoice,
  type MenuPhotoFile,
  managerPreview,
  menuWithout,
  NativeProblemLine,
  NoSelection,
  PATH_PART,
  PartedSections,
  personChoice,
  priorityChoice,
  QUIET_ROW_QUESTION,
  QuickAddRows,
  RelationRow,
  ROW_ACTION_TONE,
  type RowAction,
  type RowAsker,
  type RowDrop,
  type RowFold,
  RowForEach,
  RowList,
  type RowQuestion,
  type RowSubmenu,
  type RowSwipe,
  releaseFields,
  runsOnGlyph,
  Screen,
  SECTION_LOOK,
  type StandingMenus,
  sectionChoice,
  sectionEmoji,
  sectionGlyph,
  sectionGlyphColor,
  statusChoice,
  TaskHead,
  TaskOriginRow,
  TaskRow,
  TRY_AGAIN_WORDS,
  taskPreview,
  unassignedChoice,
  useColors,
  useDockRoom,
  useMinute,
  useRowAsker,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  WORDS_KIND,
  WordsRow,
  WordsRowSkeleton,
} from "@repo/ui-native";

import { setStringAsync } from "expo-clipboard";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
  type ComponentProps,
  memo,
  type ReactElement,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAgentPinned, useAgentPins } from "../agents/agent-pins.js";
import { layOnAgent, useWorkspaceChief } from "../agents/chief-ask.js";
import { managerMenu, useOpenManagerSettings } from "../agents/manager-menu.js";
import { useAgentRowActs, useHeldAgentStep } from "../agents/use-agent.js";
import { useArchiveAsk } from "../agents/use-agent-actions.js";
import { useManagerNames } from "../agents/use-manager-names.js";
import { useMarkManagerRead, useWorkspaceManagers } from "../agents/use-managers.js";
import { useWorkspaceStepOf } from "../agents/use-messages-made.js";
import { useTasksOpened } from "../agents/use-tasks-opened.js";
import { useWholeListRead } from "../host/host-provider.js";
import { useAppState, useWorkspaces } from "../host/use-app-state.js";
import { useInboxWaiting } from "../inbox/inbox-groups.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useKeeping } from "../keeping.js";
import {
  type ListedMember,
  type PictureOf,
  useListedMembers,
  useMemberPictures,
} from "../member-pictures.js";
import { useMenuPhotos } from "../menu-photos.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink, useOpenPullRequest } from "../open-link.js";
import { usePushStarted, usePushStood } from "../push-stood.js";
import { FocusedPlaceholderScope, useScreenOpenSpan } from "../screen-open.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { TAB_ROOT_SEARCH, useListSearchField } from "../search-field.js";
import { SwitcherBarLead, useAccountBarItem, useRailSwitcher } from "../settings-button.js";
import { useAppSidebar } from "../sidebar-shown.js";
import { TabColumns } from "../split-columns.js";
import { SPLIT_TAB, useHandToSplit, useSplitSelection } from "../split-route.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { StackBarLead } from "../stack-column-bar.js";
import { useSteady } from "../steady.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useTabDrawnCount } from "../tab-drawn.js";
import { useOnOwnTab, useOwnTab } from "../tab-route.js";
import { useHandTask } from "../tasks/handed-task.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import {
  type SectionIconAsk,
  SectionIconAsking,
  useSectionIconAsk,
} from "../tasks/section-icon-ask.js";
import { standingPressed, useStandingDrawnCount } from "../tasks/standing-drawn.js";
import { taskOpenTiming } from "../tasks/task-open.js";
import {
  useAgentPullRequestRow,
  useAgentPullRequestsOf,
  useAgentsStartedBy,
} from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { type TreeHold, useTreeHold } from "../tasks/tree-folds.js";
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
import {
  type CommentAgent,
  commentAgents,
  commentWriter,
  threadOpen,
  threadsOnBlocks,
  useCommentSettle,
  useTaskComments,
  useTaskCommentsRead,
  useTaskCommentsRetry,
  wordsMarkedOnBlocks,
} from "../tasks/use-comments.js";
import { useDescriptionPictures } from "../tasks/use-description-pictures.js";
import { useDescriptionRead } from "../tasks/use-description-read.js";
import { useFollowWrite } from "../tasks/use-following.js";
import { useFoundTask } from "../tasks/use-found-task.js";
import {
  INLINE_EDIT_MOST_CHARS,
  type InlineChrome,
  useInlineChrome,
  useInlineDescription,
  useInlineEditing,
  useInlineMentions,
} from "../tasks/use-inline-description.js";
import { useListRead } from "../tasks/use-list-read.js";
import { useOriginMessage, useTaskOriginTrail } from "../tasks/use-origin-trail.js";
import {
  askSubTaskAdd,
  type QuickAdd,
  type QuickAddInto,
  useQuickAdd,
  useSubTaskAddAsks,
} from "../tasks/use-quick-add.js";
import type { TaskRelationWrites } from "../tasks/use-relations.js";
import { useDevicePlatform } from "../tasks/use-start.js";
import {
  type AskingTaskOverview,
  type ReadListing,
  type RowAsks,
  type StatusQuestion,
  type TaskAgentLine,
  type TaskOverview,
  type TaskPlacing,
  type TaskRowDoors,
  type TasksListing,
  type TaskWrites,
  useDeleteAsk,
  useListingAsks,
  useStatusAsk,
  useTaskOverview,
  useTaskPlacing,
  useTaskReadOnOpen,
  useTaskRowWrites,
  useTasksListing,
  useTaskWrites,
} from "../tasks/use-tasks.js";
import { readDroppedItems } from "../use-attached-pictures.js";
import { useBarRoom } from "../use-bar-room.js";
import { PicturesProvider } from "../use-pictures.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { useDetailColumnBar, useListColumn, useSplitBuild } from "./app-sidebar.js";
import { useOpenCommentThread, useOpenNewComment } from "./comment-screens.js";
import { DESCRIPTION_EDIT_WORDS, EDIT_DESCRIPTION_ROUTE } from "./description-edit-screens.js";
import { useFollowingChip } from "./following-screens.js";
import { HISTORY_ROUTE } from "./history-screens.js";
import { useMoveTaskDoor } from "./move-screens.js";
import { type OpenRelation, RELATION_KIND_SYMBOL, useOpenRelation } from "./relation-screens.js";
import { TaskMissing } from "./task-missing.js";
import { tasksViewMenu } from "./tasks-view-menu.js";

const TASKS_TITLE = IOS_PLACE_WORDS.TASKS;

function useHomeStands(): boolean {
  return useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;
}

const READING_TASKS = loadingWords(TERM.TASK.many);

const TASKS_UNREAD = readFailedWords(`your ${TERM.TASK.many}`);

const SEARCH_TASKS = "Search tasks";

const WORDS = {
  MARK_DONE: "Mark done",
  PIN: "Pin",
  UNPIN: "Unpin",
  AGENTS: "Agents",
  NEW_AGENT: "New agent",
  TRY_AGAIN: TRY_AGAIN_WORDS,
  PAGES: "Pages",
  DESCRIPTION: "Description",
  EDIT_DESCRIPTION: "Edit description",
  DONE: "Done",
  DONE_EDITING: "Done editing description",
  SUB_TASKS: "Sub-tasks",
  TASK_RELATIONS: "Task relations",
  STATUS: "Status",
  SET_STATUS: "Set status",
  PRIORITY: "Priority",
  ASSIGNEE: "Assignee",
  MORE: { label: "More", symbol: GLYPH.MORE },
  COPY_LINK: "Copy link",
  RENAME: "Rename",
  RENAME_TASK: "Rename task",
  NEW_SUB_TASK: "New sub-task",
  COMMENTS: "Comments",
  DESCRIPTION_UNREAD: readFailedWords("the description"),
  DESCRIPTION_READING: loadingWords("the description"),
  COMMENTS_UNREAD: readFailedWords("the comments"),
  DELETE: "Permanently delete",
  NO_TASKS: "No tasks",
  UNLISTED_TASK: "Task",
  STOP: "Stop",
  ARCHIVE: "Archive",
  UNARCHIVE: "Unarchive",
  ARCHIVED: "Archived",
  OPEN_PULL_REQUEST: "Open pull request",
} as const;

const LINE_PART = " · ";

const NO_COMMENTS: readonly DescriptionCommentThread[] = [];

const NONE_OPEN: ReadonlySet<string> = new Set();

function openOnWeb(destination: LinkDestination, workspace: Workspace | undefined): void {
  if (workspace === undefined) return;
  openInSafari(linkOf(destination, workspace.slug ?? workspace.id));
}

function copyTaskLink(task: TaskSummary, workspace: Workspace | undefined): void {
  if (workspace === undefined) return;
  setStringAsync(
    linkOf(
      { kind: LINK_DESTINATION.TASK, taskId: taskLinkStep(task) },
      workspace.slug ?? workspace.id,
    ),
  )
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error("The task's link could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

function askRename(task: TaskSummary, rename: (taskId: string, name: string) => void): void {
  askForName({
    title: WORDS.RENAME_TASK,
    act: WORDS.RENAME,
    name: task.name,
    onName: (name) => rename(task.id, name),
  });
}

function statusSubmenu(
  task: TaskSummary,
  setStatus: (taskId: string, status: TaskStatus) => void,
): RowSubmenu {
  return {
    label: WORDS.STATUS,
    symbol: GLYPH.STATUS,
    choices: TASK_STATUS_ORDER.map((status) =>
      statusChoice(status, {
        heard: `${WORDS.SET_STATUS}: ${TASK_STATUS_WORDS[status]}`,
        on: task.status === status,
        onPress: () => setStatus(task.id, status),
      }),
    ),
  };
}

function settleSwipes(
  task: TaskSummary,
  setStatus: (taskId: string, status: TaskStatus) => void,
): readonly RowSwipe[] {
  const markDone: readonly RowSwipe[] =
    task.status === TASK_STATUS.DONE
      ? []
      : [
          {
            label: WORDS.MARK_DONE,
            symbol: GLYPH.CHECK,
            tone: ROW_ACTION_TONE.DONE,
            onPress: () => setStatus(task.id, TASK_STATUS.DONE),
          },
        ];

  return [...markDone, statusSubmenu(task, setStatus)];
}

function sectionSubmenu(task: TaskSummary, placing: TaskPlacing): RowSubmenu | undefined {
  const standing = placing.sectionOf(task.id);
  const { newSection } = placing;

  if (placing.sections.length === 0 && standing === undefined && newSection === undefined) {
    return undefined;
  }

  const make: readonly RowAction[] =
    newSection === undefined
      ? []
      : [
          {
            label: NEW_SECTION,
            symbol: GLYPH.ADD_SECTION,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => askNewSection({ newSection }, task),
          },
        ];

  return {
    label: MOVE_TO_SECTION,
    symbol: GLYPH.MOVE,
    choices: placing.sections.map((section) =>
      sectionChoice(section.title, section.icon, {
        id: section.id,
        on: section.id === standing,
        onPress: () => {
          if (section.id !== standing) placing.moveToSection(task.id, section.id);
        },
      }),
    ),
    actions: [
      ...make,
      ...(standing === undefined
        ? []
        : [
            {
              label: REMOVE_FROM_SECTION,
              symbol: GLYPH.REMOVE_FROM_SECTION,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => placing.moveToSection(task.id, null),
            },
          ]),
    ],
  };
}

function present(submenu: RowSubmenu | undefined): readonly RowSubmenu[] {
  return submenu === undefined ? [] : [submenu];
}

function barSubmenu(submenu: RowSubmenu): BarMenu {
  return {
    label: submenu.label,
    symbol: submenu.symbol,
    choices: submenu.choices,
    actions: (submenu.actions ?? []).map((action) => ({
      label: action.label,
      symbol: action.symbol,
      destructive: action.tone === ROW_ACTION_TONE.DESTRUCTIVE,
      onPress: action.onPress,
    })),
  };
}

function relationSubmenu(task: TaskSummary, openRelation: OpenRelation): RowSubmenu {
  return {
    label: TASK_RELATION_MENU,
    symbol: GLYPH.RELATIONS,
    choices: [],
    actions: TASK_RELATION_ORDER.map((kind) => ({
      label: TASK_RELATION_VERBS[kind].choose,
      symbol: RELATION_KIND_SYMBOL[kind],
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => openRelation(task, kind),
    })),
  };
}

function rowActions(actions: BarMenu["actions"]): readonly RowAction[] {
  return actions.map((action) => ({
    label: action.label,
    symbol: action.symbol,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: action.onPress,
  }));
}

function removeParentActs(task: TaskSummary, relations: TaskRelationWrites): readonly RowAction[] {
  if (task.parentTaskId === undefined) return [];

  return [
    {
      label: REMOVE_PARENT,
      symbol: GLYPH.UNLINK,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => relations.removeParent(task.id),
    },
  ];
}

function followActs(
  task: TaskSummary,
  listing: Pick<TasksListing, "follow" | "readerId">,
): readonly RowAction[] {
  const { readerId } = listing;

  if (task.followers === undefined || readerId === undefined) return [];
  const reader = task.followers.find((each) => each.userId === readerId);

  if (reader === undefined) {
    return [
      {
        label: FOLLOWING_WORDS.FOLLOW,
        symbol: GLYPH.FOLLOW,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => listing.follow(task.id, true),
      },
    ];
  }

  const assigned = reader.assignee === true;

  return [
    {
      label: FOLLOWING_WORDS.UNFOLLOW,
      symbol: GLYPH.UNFOLLOW,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => listing.follow(task.id, false),
      disabled: assigned,
      detail: assigned ? FOLLOWING_WORDS.ASSIGNEE_STAYS : undefined,
    },
  ];
}

const MOVE_TO_WORDS = { MOVE_TO: "Move to", ANOTHER_WORKSPACE: "Another workspace" } as const;

function moveToEntries(
  task: TaskSummary,
  listing: Pick<TasksListing, "placing" | "doors">,
): LongPressGroup {
  const section = sectionSubmenu(task, listing.placing);
  const another = listing.doors.moveDoor(task);

  if (section === undefined) return rowActions(moveActions(another));

  const away: readonly RowAction[] =
    another === undefined
      ? []
      : [
          {
            label: MOVE_TO_WORDS.ANOTHER_WORKSPACE,
            symbol: GLYPH.MOVE,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: another,
          },
        ];

  return [
    { ...section, label: MOVE_TO_WORDS.MOVE_TO, actions: [...(section.actions ?? []), ...away] },
  ];
}

function moreSubmenu(
  task: TaskSummary,
  listing: RowListing,
  openRelation: OpenRelation,
): RowSubmenu {
  const moveTo = moveToEntries(task, listing);

  return {
    ...WORDS.MORE,
    choices: [],
    submenus: [relationSubmenu(task, openRelation), ...moveTo.filter(isRowSubmenu)],
    actions: [
      {
        label: WORDS.COPY_LINK,
        symbol: GLYPH.LINK,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => copyTaskLink(task, listing.workspace),
      },
      {
        label: VERB.OPEN_IN_BROWSER,
        symbol: GLYPH.OPEN_EXTERNALLY,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () =>
          openOnWeb({ kind: LINK_DESTINATION.TASK, taskId: task.id }, listing.workspace),
      },
      ...rowActions(historyActions(task, listing.doors.history)),
      ...removeParentActs(task, listing.relations),
      ...followActs(task, listing),
      ...moveTo.filter((entry): entry is RowAction => !isRowSubmenu(entry)),
    ],
  };
}

function isRowSubmenu(entry: RowSwipe): entry is RowSubmenu {
  return "choices" in entry;
}

type RowActsResult = {
  readonly trailingActions: readonly RowSwipe[];
  readonly leadingActions: readonly RowSwipe[];
  readonly menu: readonly LongPressGroup[];
  readonly question: RowQuestion;
};

type RowListing = Pick<
  TasksListing,
  | "workspace"
  | "pin"
  | "markRead"
  | "rename"
  | "setPriority"
  | "setAssignee"
  | "members"
  | "pictureOf"
  | "menuPhotoOf"
  | "relations"
  | "placing"
  | "follow"
  | "readerId"
  | "doors"
  | "rowAsks"
>;

function rowActs(
  task: TaskSummary,
  unread: boolean,
  listing: RowListing,
  asks: RowAsks,
  openRelation: OpenRelation,
): RowActsResult {
  const pinned = task.pinnedAt !== undefined;

  const pin = {
    label: pinned ? WORDS.UNPIN : WORDS.PIN,
    symbol: pinned ? GLYPH.UNPIN : GLYPH.PIN,
    tone: ROW_ACTION_TONE.PIN,
    onPress: () => listing.pin(task.id, !pinned),
  };

  return {
    question: asks.question(task.id),
    trailingActions: settleSwipes(task, asks.setStatus),
    leadingActions: [pin],
    menu: [
      [
        {
          label: WORDS.RENAME,
          symbol: GLYPH.RENAME,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => askRename(task, listing.rename),
        },
        {
          label: unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
          symbol: unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => listing.markRead(task.id, !unread),
        },
      ],
      [
        statusSubmenu(task, asks.setStatus),
        {
          label: WORDS.PRIORITY,
          symbol: GLYPH.PRIORITY_BARS,
          choices: priorityChoices(task, listing.setPriority),
        },
        {
          label: WORDS.ASSIGNEE,
          symbol: GLYPH.PERSON,
          choices: assigneeChoices(task, listing.members, listing.menuPhotoOf, listing.setAssignee),
        },
      ],
      [{ ...pin, tone: ROW_ACTION_TONE.NEUTRAL }, moreSubmenu(task, listing, openRelation)],
      [
        {
          label: WORDS.DELETE,
          symbol: GLYPH.DELETE,
          tone: ROW_ACTION_TONE.DESTRUCTIVE,
          onPress: () => asks.askDelete(task),
        },
      ],
    ],
  };
}

function taskRowPreview(task: TaskSummary, listing: TasksListing) {
  const glance = listing.glanceOf(task.id);

  return taskPreview({
    name: task.name,
    status: task.status ?? TASK_STATUS.TODO,
    taskKey: keyOf(task, listing.workspace),
    repository: task.repository?.split("/").at(-1),
    needsYou: glance.waiting,
    agents: glance.agents.map((agent) => ({
      id: agent.id,
      name: agentName(agent),
      harness: providerOf(agent.model),
      status: agent.status,
      held: heldWords(agent),
    })),
  });
}

export function StatusQuestionAsk({ question }: { readonly question: StatusQuestion }) {
  return (
    <ConfirmAsk
      title={question.words.title}
      message={question.words.body}
      act={question.words.verb}
      destructive={question.destructive}
      presented={question.presented && question.asker === undefined}
      onAct={question.confirm}
      onDismiss={question.dismiss}
    />
  );
}

function keyOf(task: TaskSummary, workspace: Workspace | undefined): string | undefined {
  if (workspace === undefined || task.number === undefined) return undefined;

  return taskKey(workspace.name, task.number);
}

function rowFace(face: TaskRowFace | undefined, pictureOf: (userId: string) => string | undefined) {
  if (face === undefined) return {};

  if (face.kind === TASK_ROW_FACE.NOBODY) return { unassigned: true };

  const assignee: Face = { name: face.name, id: face.userId, picture: pictureOf(face.userId) };

  return { assignee };
}

function taskPath(task: TaskSummary, workspace: Workspace | undefined): readonly string[] {
  return [task.repository ?? undefined, keyOf(task, workspace)].filter(
    (step): step is string => step !== undefined && step !== "",
  );
}

export const TaskListRow = memo(function TaskListRow({
  task,
  listing,
  depth,
  open,
  onToggle,
  keyed,
}: {
  readonly task: TaskSummary;
  readonly listing: TasksListing;
  readonly depth?: number | undefined;
  readonly open?: boolean | undefined;
  readonly onToggle?: ((taskId: string) => void) | undefined;
  readonly keyed: boolean;
}) {
  const look = listing.lookOf(task);
  const openRelation = useOpenRelation();
  const asker = useRowAsker();
  const asks = listing.rowAsks(asker);

  return (
    <TaskRow
      id={task.id}
      name={task.name}
      status={task.status ?? TASK_STATUS.TODO}
      unread={look.unread}
      finished={taskFinished(task)}
      agents={look.agents}
      blocked={task.blocked === true}
      subTasks={listing.subTasksOf(task.id)}
      {...rowFace(listing.faceOf(task), listing.pictureOf)}
      at={look.at}
      taskKey={keyed ? keyOf(task, listing.workspace) : undefined}
      {...rowActs(task, look.unread, listing, asks, openRelation)}
      statusMenu={statusSubmenu(task, asks.setStatus)}
      preview={taskRowPreview(task, listing)}
      link={
        listing.workspace === undefined
          ? undefined
          : linkOf(
              { kind: LINK_DESTINATION.TASK, taskId: task.id },
              listing.workspace.slug ?? listing.workspace.id,
            )
      }
      depth={depth}
      fold={
        open === undefined || onToggle === undefined
          ? undefined
          : { open, onToggle: () => onToggle(task.id) }
      }
    />
  );
});

export function TaskRows({
  tasks,
  listing,
}: {
  readonly tasks: readonly TaskSummary[];
  readonly listing: TasksListing;
}) {
  return (
    <RowForEach data={tasks} keyOf={(task) => task.id}>
      {(task) => <TaskListRow task={task} listing={listing} keyed />}
    </RowForEach>
  );
}

function droppedTask(tree: TaskTree, url: string): TaskSummary | undefined {
  const place = readLink(url)?.place;

  if (place?.kind !== LINK_DESTINATION.TASK) return undefined;

  const listed = [
    ...(tree.pinned === undefined ? [] : [tree.pinned]),
    ...(tree.following === undefined ? [] : [tree.following]),
    ...tree.sections,
    ...tree.tasks,
  ]
    .flatMap((group) => group.rows)
    .map(({ task }) => task);

  return listed.find((task) => task.id === place.taskId || String(task.number) === place.taskId);
}

const dropsMade = new Map<string, number>();
const dropsLanded = new Map<string, number>();

function countDrop(taskId: string): (landed: boolean) => boolean {
  const drop = (dropsMade.get(taskId) ?? 0) + 1;
  dropsMade.set(taskId, drop);

  return (landed) => {
    if (!landed) return false;
    const newest = dropsLanded.get(taskId) ?? 0;

    if (newest > drop) return false;
    dropsLanded.set(taskId, drop);

    return true;
  };
}

function placeIn(
  group: TaskTreeGroup,
  listing: ReadListing,
): ((task: TaskSummary) => void) | undefined {
  if (group.kind === TASK_TREE_GROUP.FOLLOWING) return undefined;

  if (group.kind === TASK_TREE_GROUP.PINNED) {
    return (task) => {
      countDrop(task.id)(true);

      if (listing.sectionOf(task.id) !== undefined) void listing.place(task.id, null);
      listing.pin(task.id, true);
    };
  }

  return placeInto(group.kind === TASK_TREE_GROUP.SECTION ? group.key : null, listing);
}

function placeInto(sectionId: string | null, listing: ReadListing): (task: TaskSummary) => void {
  return (task) => {
    const newest = countDrop(task.id);
    void listing.place(task.id, sectionId).then((landed) => {
      if (newest(landed) && task.pinnedAt !== undefined) listing.pin(task.id, false);
    });
  };
}

function dropTask(place: (task: TaskSummary) => void, listing: ReadListing): (url: string) => void {
  return (url) => {
    const task = droppedTask(listing.tree, url);

    if (task !== undefined) place(task);
  };
}

function dropOnto(group: TaskTreeGroup, listing: ReadListing): ((url: string) => void) | undefined {
  const place = placeIn(group, listing);

  return place === undefined ? undefined : dropTask(place, listing);
}

type OpenedParents = {
  readonly opened: ReadonlySet<string>;
  readonly toggle: (taskId: string) => void;
};

function treeParents(hold: TreeHold): OpenedParents {
  return { opened: hold.opened, toggle: hold.toggleParent };
}

function FoldedRows({
  rows,
  listing,
  parents,
}: {
  readonly rows: TaskTreeGroup["rows"];
  readonly listing: TasksListing;
  readonly parents: OpenedParents;
}) {
  const { opened, toggle } = parents;
  const visible = useMemo(() => visibleTaskRows(rows, opened), [rows, opened]);

  return (
    <RowForEach data={visible} keyOf={({ row }) => row.task.id}>
      {({ row: { task, depth }, hasChildren, open }) => (
        <TaskListRow
          task={task}
          listing={listing}
          keyed={false}
          depth={depth}
          open={hasChildren ? open : undefined}
          onToggle={toggle}
        />
      )}
    </RowForEach>
  );
}

const SECTION_MENU_WORDS = {
  NEW_TASK: "New task",
  RENAME_SECTION: "Rename section",
  DELETE_SECTION: "Delete section",
  CREATE_SECTION: "Create section",
} as const;

function movesIntoWords(name: string): string {
  return `“${name}” moves into it`;
}

function askNewSection(
  placing: { readonly newSection: NonNullable<TaskPlacing["newSection"]> },
  task?: TaskSummary,
): void {
  askForWords({
    title: NEW_SECTION,
    message: task === undefined ? undefined : movesIntoWords(task.name),
    kind: WORDS_KIND.NAME,
    acts: [
      {
        label: SECTION_MENU_WORDS.CREATE_SECTION,
        onWords: (title) => placing.newSection(title, task),
      },
    ],
  });
}

function iconAct(
  section: TaskSection,
  placing: Pick<TaskPlacing, "setSectionIcon">,
  askIcon: SectionIconAsk,
): RowAction {
  return {
    label: section.icon === undefined ? SECTION_ICON_ACT.ADD : SECTION_ICON_ACT.CHANGE,
    symbol: GLYPH.CHANGE_ICON,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: () => askIcon(section.icon, (icon) => placing.setSectionIcon(section, icon)),
  };
}

type GroupMenuDoors = {
  readonly listing: TasksListing;
  readonly newTask: (() => void) | undefined;
  readonly askIcon: SectionIconAsk | undefined;
};

function groupMenu(group: TaskTreeGroup, doors: GroupMenuDoors): readonly LongPressGroup[] {
  const { listing, newTask, askIcon } = doors;
  const { placing } = listing;
  const unread = group.rows.map(({ task }) => task).filter((task) => listing.lookOf(task).unread);

  const read: LongPressGroup =
    unread.length === 0
      ? []
      : [
          {
            label: MARK_ALL_READ,
            symbol: GLYPH.MARK_READ,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => {
              for (const task of unread) listing.markRead(task.id, false);
            },
          },
        ];

  if (group.kind === TASK_TREE_GROUP.SECTION) {
    const section = placing.sections.find((each) => each.id === group.key);

    if (section === undefined) return [read];

    return [
      newTask === undefined
        ? []
        : [
            {
              label: SECTION_MENU_WORDS.NEW_TASK,
              symbol: GLYPH.NEW_TASK,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: newTask,
            },
          ],
      [
        {
          label: WORDS.RENAME,
          symbol: GLYPH.RENAME,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () =>
            askForName({
              title: SECTION_MENU_WORDS.RENAME_SECTION,
              act: WORDS.RENAME,
              name: section.title,
              onName: (title) => placing.renameSection(section, title),
            }),
        },
        ...(askIcon === undefined ? [] : [iconAct(section, placing, askIcon)]),
        ...read,
      ],
      [
        {
          label: SECTION_MENU_WORDS.DELETE_SECTION,
          symbol: GLYPH.DELETE,
          tone: ROW_ACTION_TONE.DESTRUCTIVE,
          onPress: () => placing.deleteSection(section),
        },
      ],
    ];
  }

  return [read];
}

function groupQuickAddInto(
  group: TaskTreeGroup,
  workspaceId: string | undefined,
): QuickAddInto | undefined {
  if (group.title === undefined) return undefined;

  if (group.kind === TASK_TREE_GROUP.SECTION) return { workspaceId, sectionId: group.key };

  return undefined;
}

const NO_QUICK_ADD: QuickAddInto = { workspaceId: undefined };

function foldAfterRelease(quick: QuickAdd, shut: boolean, fold: (shut: boolean) => void): void {
  if (!shut || !quick.drafting) {
    fold(shut);

    return;
  }

  void releaseFields().then(() => fold(shut));
}

function newTaskInWords(title: string): string {
  return `${SECTION_MENU_WORDS.NEW_TASK} in ${title}`;
}

function headerAdd(
  group: TaskTreeGroup,
  opens: () => void,
): ComponentProps<typeof ListSection>["add"] {
  const label = newTaskInWords(group.title ?? "");

  return { label, acts: [{ label, symbol: GLYPH.ADD, onPress: opens }] };
}

function MyTasksSection({
  listing,
  hold,
  count,
  foldable,
}: {
  readonly listing: TasksListing;
  readonly hold: TreeHold;
  readonly count: number;
  readonly foldable: boolean;
}) {
  const make = listing.placing.newSection;

  const act =
    make === undefined
      ? undefined
      : {
          label: NEW_SECTION,
          symbol: GLYPH.ADD_SECTION,
          onPress: () => askNewSection({ newSection: make }),
        };

  return (
    <ListSection
      title={listing.tree.tasksHead}
      menu={act === undefined ? undefined : [[{ ...act, tone: ROW_ACTION_TONE.NEUTRAL }]]}
      count={count}
      foldable={foldable}
      folded={foldable && hold.tasksFolded}
      onFold={(shut) => hold.setTasksFolded(shut)}
      leadColumn={LEAD_COLUMN.TASK}
      look={SECTION_LOOK.GROUP}
      onDropLink={dropTask(placeInto(null, listing), listing)}
      add={act === undefined ? undefined : { label: NEW_SECTION, acts: [act] }}
    >
      {null}
    </ListSection>
  );
}

function UnreadSection({
  unread,
  listing,
  hold,
}: {
  readonly unread: readonly HomeRun<ListedAgent>[];
  readonly listing: TasksListing;
  readonly hold: TreeHold;
}) {
  const markManagerRead = useMarkManagerRead();

  const markAllRead = () => {
    for (const run of unread) {
      if (run.kind === HOME_RUN.MANAGER) markManagerRead(run.agent.id);
      else {
        for (const { task } of run.rows) {
          if (listing.lookOf(task).unread) listing.markRead(task.id, false);
        }
      }
    }
  };

  const count = homeRunsCount(unread);

  return (
    <ListSection
      title={UNREAD_HEAD}
      glyph={GLYPH.UNREAD}
      leadColumn={LEAD_COLUMN.TASK}
      look={SECTION_LOOK.GROUP}
      count={count}
      foldable
      folded={hold.unreadFolded}
      onFold={hold.setUnreadFolded}
      menu={[
        [
          {
            label: MARK_ALL_READ,
            symbol: GLYPH.MARK_READ,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: markAllRead,
          },
        ],
      ]}
    >
      <HomeRuns runs={unread} listing={listing} hold={hold} />
    </ListSection>
  );
}

function HomeRuns({
  runs,
  listing,
  hold,
}: {
  readonly runs: readonly HomeRun<ListedAgent>[];
  readonly listing: TasksListing;
  readonly hold: TreeHold;
}) {
  const asking = useAgentRowAsk();

  return runs.map((run, at) =>
    run.kind === HOME_RUN.MANAGER ? (
      <ManagerTaskRow key={run.agent.id} agent={run.agent} asking={asking} />
    ) : (
      <FoldedRows key={at} rows={run.rows} listing={listing} parents={treeParents(hold)} />
    ),
  );
}

function GroupSection({
  group,
  runs,
  listing,
  hold,
}: {
  readonly group: TaskTreeGroup;
  readonly runs?: readonly HomeRun<ListedAgent>[] | undefined;
  readonly listing: TasksListing;
  readonly hold: TreeHold;
}) {
  const askIcon = useSectionIconAsk();

  const headed = group.title !== undefined;
  const into = groupQuickAddInto(group, listing.workspace?.id);
  const quick = useQuickAdd(into ?? NO_QUICK_ADD, listing.placing.placeStarted);
  const home = useHomeStands();
  const folded = headed && hold.folded(group);
  const count = runs === undefined ? group.rows.length : homeRunsCount(runs);

  const addTask =
    into === undefined
      ? undefined
      : () => {
          if (folded) hold.setFolded(group, false);
          quick.open();
        };

  const lines = (
    <QuickAddRows
      drafting={quick.drafting}
      words={quick.words}
      onWords={quick.setWords}
      onAdd={quick.add}
      onClose={quick.close}
      pending={quick.pending}
      note={quick.note}
      maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
    />
  );

  return (
    <ListSection
      menu={headed ? groupMenu(group, { listing, newTask: addTask, askIcon }) : undefined}
      title={group.title}
      glyph={headed ? groupHeadGlyph(group) : undefined}
      glyphColor={
        group.kind === TASK_TREE_GROUP.SECTION ? sectionGlyphColor(group.icon) : undefined
      }
      emoji={group.kind === TASK_TREE_GROUP.SECTION ? sectionEmoji(group.icon) : undefined}
      leadColumn={LEAD_COLUMN.TASK}
      look={SECTION_LOOK.GROUP}
      count={count}
      foldable={headed && (count > 0 || quick.drafting || quick.pending.length > 0)}
      folded={folded}
      onFold={(shut) => foldAfterRelease(quick, shut, (next) => hold.setFolded(group, next))}
      onDropLink={headed ? dropOnto(group, listing) : undefined}
      add={!home && count > 0 && addTask !== undefined ? headerAdd(group, addTask) : undefined}
    >
      {home ? null : lines}
      {runs === undefined ? (
        <FoldedRows rows={group.rows} listing={listing} parents={treeParents(hold)} />
      ) : (
        <HomeRuns runs={runs} listing={listing} hold={hold} />
      )}
      {home ? lines : null}
      {(!home && count > 0) || addTask === undefined || quick.drafting ? null : (
        <AddRow label={ADD_TASK} onPress={addTask} />
      )}
    </ListSection>
  );
}

function notRead(shows: ListShows, onRefresh: () => Promise<void>): ReactElement | undefined {
  if (shows === LIST_SHOWS.READING)
    return <EmptyState title={READING_TASKS} symbol={GLYPH.TASK} loading />;

  if (shows === LIST_SHOWS.FAILED) {
    return (
      <EmptyState
        title={TASKS_UNREAD}
        symbol={GLYPH.TASK}
        readFailed
        action={{
          label: TRY_AGAIN_WORDS,
          onPress: () => {
            void onRefresh();
          },
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    );
  }

  return undefined;
}

function useHomeGroups(tree: TaskTree, managers: readonly ListedAgent[]): HomeGroups<ListedAgent> {
  const pins = useAgentPins();

  return useMemo(() => homeGroups({ tree, managers, pins }), [tree, managers, pins]);
}

function managerIds(runs: readonly HomeRun<ListedAgent>[]): readonly string[] {
  return homeRunManagers(runs).map((agent) => agent.id);
}

function shownRowIds(rows: TaskTreeGroup["rows"], hold: TreeHold): readonly string[] {
  return visibleTaskRows(rows, hold.opened).map(({ row }) => row.task.id);
}

function unreadIds(home: HomeGroups<ListedAgent>, hold: TreeHold): readonly string[] {
  return home.unread.flatMap((run) =>
    run.kind === HOME_RUN.MANAGER ? [run.agent.id] : shownRowIds(run.rows, hold),
  );
}

function risingIds(home: HomeGroups<ListedAgent>): readonly string[] {
  return home.unread.flatMap((run) =>
    run.kind === HOME_RUN.ROWS ? run.rows.map((row) => row.task.id) : [run.agent.id],
  );
}

function newAboveKeys(home: HomeGroups<ListedAgent>, tree: TaskTree): readonly string[] {
  return [
    ...home.unread.flatMap((run) => (run.kind === HOME_RUN.MANAGER ? [run.agent.id] : [])),
    ...managerIds(home.pinned),
    ...treeGroups(tree).flatMap((group) => group.rows.map((row) => row.task.id)),
  ];
}

function treeGroups(tree: TaskTree) {
  return [
    ...(tree.pinned === undefined ? [] : [tree.pinned]),
    ...(tree.following === undefined ? [] : [tree.following]),
    ...tree.sections,
    ...tree.tasks,
  ];
}

function shownTaskIds(home: HomeGroups<ListedAgent>, hold: TreeHold): readonly string[] {
  const { tree } = home;
  const underMyTasks = new Set([...tree.sections, ...tree.tasks]);

  const groups = treeGroups(tree)
    .filter((group) => !(group.title !== undefined && hold.folded(group)))
    .filter((group) => !(underMyTasks.has(group) && hold.tasksFolded))
    .flatMap((group) => shownRowIds(group.rows, hold));

  const pinned = homePinnedGroup(home);
  const pinnedShown = pinned !== undefined && !hold.folded(pinned);

  return [
    ...(hold.unreadFolded ? [] : unreadIds(home, hold)),
    ...(pinnedShown ? managerIds(home.pinned) : []),
    ...groups,
  ];
}

function treeEmpty(tree: TaskTree): boolean {
  return treeGroups(tree).every((group) => group.rows.length === 0);
}

function useTasksFirstLoaded(workspaceId: string | undefined, loaded: boolean): boolean {
  const [latched, setLatched] = useState<{ readonly workspaceId: string | undefined } | undefined>(
    () => (loaded ? { workspaceId } : undefined),
  );

  const held = latched !== undefined && latched.workspaceId === workspaceId;

  if (loaded && !held) setLatched({ workspaceId });

  return held || loaded;
}

type TasksTreeProps = {
  readonly listing: TasksListing;
  readonly hold: TreeHold;
  readonly look: ListLook;
  readonly search: string;
  readonly selected?: string | undefined;
  readonly onSelect: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
};

function TasksTree({ listing, hold, look, search, selected, onSelect, onRefresh }: TasksTreeProps) {
  const { tree } = listing;
  const listRead = useListRead();
  const read = useWholeListRead() ? listRead : LIST_READ.READING;

  const viewHeld =
    listing.treeViewKnown || (listing.workspace === undefined && listRead === LIST_READ.READ);

  const shows = heldListShows(!treeEmpty(tree), read, viewHeld);
  useTabDrawnCount(PRODUCT_SURFACE.TASKS, shows === LIST_SHOWS.ROWS);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const homeStands = useHomeStands();
  const appSidebar = useAppSidebar();
  const managers = useWorkspaceManagers(homeStands ? listing.workspace?.id : undefined);
  const home = useHomeGroups(tree, managers);
  const { chief, none: noChief } = useWorkspaceChief();

  const open = (id: string) => {
    if (managers.some((agent) => agent.id === id)) router.push(onOwnTab(iosAgentRoute(id)));
    else onSelect(id);
  };

  const found = listing.found;
  const workspaceId = listing.workspace?.id;

  const firstLoaded = useTasksFirstLoaded(
    workspaceId,
    shows === LIST_SHOWS.ROWS || shows === LIST_SHOWS.EMPTY,
  );

  const newAbove = useMemo(
    () => ({
      keys: newAboveKeys(home, tree),
      rising: risingIds(home),
      shown: shownTaskIds(home, hold),
      narrowing: [workspaceId, firstLoaded],
    }),
    [home, tree, hold, workspaceId, firstLoaded],
  );

  if (search.trim() !== "") {
    if (found.length === 0) {
      if (listing.searching)
        return <EmptyState title={READING_TASKS} symbol={GLYPH.SEARCH} loading />;

      return (
        notRead(shows, onRefresh) ?? (
          <EmptyState
            title={noResultsForWords(search)}
            symbol={GLYPH.SEARCH}
            description={NO_RESULTS_HINT}
          />
        )
      );
    }

    return (
      <RowList look={look} selected={selected} onSelect={onSelect} onRefresh={onRefresh}>
        <ListSection>
          <TaskRows tasks={found} listing={listing} />
        </ListSection>
      </RowList>
    );
  }

  const unread = notRead(shows, onRefresh);

  if (unread !== undefined && appSidebar) return unread;

  const none = shows === LIST_SHOWS.EMPTY;

  const noneYet =
    none && chief !== undefined ? (
      <EmptyState
        title={noneYetWords(TERM.TASK)}
        symbol={GLYPH.TASK}
        description={CHIEF_OF_STAFF_WORDS.ASK_TO_START}
      />
    ) : undefined;

  return (
    <RowList
      look={look}
      headersPin
      selected={selected}
      onSelect={open}
      onRefresh={onRefresh}
      newAbove={newAbove}
      empty={unread ?? noneYet}
    >
      {unread === undefined ? (
        <TreeSections listing={listing} hold={hold} home={home} />
      ) : (
        <PartedSections>
          {home.unread.length === 0 ? null : (
            <UnreadSection unread={home.unread} listing={listing} hold={hold} />
          )}
          <PinnedSection home={home} listing={listing} hold={hold} />
        </PartedSections>
      )}
      {none && noChief ? <ListSection footer={WORDS.NO_TASKS}>{null}</ListSection> : null}
    </RowList>
  );
}

function PinnedSection({
  home,
  listing,
  hold,
}: {
  readonly home: HomeGroups<ListedAgent>;
  readonly listing: TasksListing;
  readonly hold: TreeHold;
}) {
  const pinned = homePinnedGroup(home);

  if (pinned === undefined) return null;

  return (
    <GroupSection
      group={pinned}
      runs={home.pinned.length === 0 ? undefined : home.pinned}
      listing={listing}
      hold={hold}
    />
  );
}

function TreeSections({
  listing,
  hold,
  home,
}: {
  readonly listing: TasksListing;
  readonly hold: TreeHold;
  readonly home: HomeGroups<ListedAgent>;
}) {
  const { tree } = home;

  const underMyTasks = [...tree.sections, ...tree.tasks].reduce(
    (count, group) => count + group.rows.length,
    0,
  );

  const underMyTasksAny = tree.sections.length + tree.tasks.length > 0;
  const myTasksFolded = underMyTasksAny && hold.tasksFolded;

  return (
    <PartedSections>
      {home.unread.length === 0 ? null : (
        <UnreadSection unread={home.unread} listing={listing} hold={hold} />
      )}
      <PinnedSection home={home} listing={listing} hold={hold} />
      {tree.following === undefined ? null : (
        <GroupSection group={tree.following} listing={listing} hold={hold} />
      )}
      <MyTasksSection
        listing={listing}
        hold={hold}
        count={underMyTasks}
        foldable={underMyTasksAny}
      />
      {myTasksFolded ? null : (
        <PartedSections>
          {[...tree.sections, ...tree.tasks].map((group) => (
            <GroupSection key={group.key} group={group} listing={listing} hold={hold} />
          ))}
        </PartedSections>
      )}
    </PartedSections>
  );
}

function groupHeadGlyph(group: TaskTreeGroup): Glyph {
  switch (group.kind) {
    case TASK_TREE_GROUP.PINNED:
      return GLYPH.PIN;
    case TASK_TREE_GROUP.FOLLOWING:
      return GLYPH.FOLLOW;
    case TASK_TREE_GROUP.SECTION:
      return sectionGlyph(group.icon);
    case TASK_TREE_GROUP.ALL:
      return GLYPH.TASK;
  }
}

interface TaskMenuDoors extends TaskRowDoors {
  readonly askDelete: (task: TaskSummary) => void;
  readonly copyWords: (words: string) => void;
  readonly editDescription: (task: TaskSummary) => void;
  readonly openRelation: OpenRelation;
}

function historyActions(task: TaskSummary, open: (task: TaskSummary) => void): BarMenu["actions"] {
  return [
    {
      label: VERSION_HISTORY_WORDS.TITLE,
      symbol: GLYPH.HISTORY,
      onPress: () => open(task),
    },
  ];
}

function editActions(task: TaskSummary, open: (task: TaskSummary) => void): BarMenu["actions"] {
  return [{ label: WORDS.EDIT_DESCRIPTION, symbol: GLYPH.EDIT, onPress: () => open(task) }];
}

function moveActions(open: (() => void) | undefined): BarMenu["actions"] {
  return open === undefined
    ? []
    : [{ label: TASK_MOVE_WORDS.TITLE, symbol: GLYPH.MOVE, onPress: open }];
}

function whereEntries(
  overview: TaskOverview,
  copyWords: TaskMenuDoors["copyWords"],
): readonly BarMenuEntry[] {
  const { task, document } = overview;

  const copyLink = {
    label: WORDS.COPY_LINK,
    symbol: GLYPH.LINK,
    onPress: () => copyTaskLink(task, overview.workspace),
  };

  const openInBrowser = {
    label: VERB.OPEN_IN_BROWSER,
    symbol: GLYPH.OPEN_EXTERNALLY,
    onPress: () => openOnWeb({ kind: LINK_DESTINATION.TASK, taskId: task.id }, overview.workspace),
  };

  if (document === undefined) return [copyLink, openInBrowser];

  const copy: BarMenu = {
    label: VERB.COPY,
    symbol: GLYPH.COPY,
    choices: [],
    actions: [
      {
        label: COPY_DESCRIPTION,
        symbol: GLYPH.COPY,
        onPress: () => copyWords(descriptionMarkdown(document)),
      },
      copyLink,
    ],
  };

  return [copy, openInBrowser];
}

function taskMenu(overview: TaskOverview, doors: TaskMenuDoors): BarMenu {
  const { task } = overview;

  return {
    ...WORDS.MORE,
    choices: [],
    actions: [],
    groups: [
      { items: whereEntries(overview, doors.copyWords) },
      {
        items: [
          {
            label: WORDS.RENAME,
            symbol: GLYPH.RENAME,
            onPress: () => askRename(task, overview.rename),
          },
          ...editActions(task, doors.editDescription),
          ...historyActions(task, doors.history),
          ...moveActions(doors.moveDoor(task)),
        ],
      },
      {
        items: [
          {
            label: WORDS.NEW_SUB_TASK,
            symbol: GLYPH.ADD,
            onPress: () => askSubTaskAdd(task.id),
          },
          ...removeParentActs(task, overview.relations).map((action) => ({
            label: action.label,
            symbol: action.symbol,
            onPress: action.onPress,
          })),
          ...[
            relationSubmenu(task, doors.openRelation),
            ...present(sectionSubmenu(task, overview.placing)),
          ].map(barSubmenu),
        ],
      },
      {
        items: [
          {
            label: WORDS.DELETE,
            symbol: GLYPH.DELETE,
            destructive: true,
            onPress: () => doors.askDelete(task),
          },
        ],
      },
    ],
  };
}

function taskActs(
  task: TaskSummary,
  doors: {
    readonly newAgent: (task: TaskSummary) => void;
  },
): readonly BarAction[] {
  return [
    {
      label: WORDS.NEW_AGENT,
      symbol: GLYPH.AGENT,
      onPress: () => doors.newAgent(task),
    },
  ];
}

function useNewAgent(): (task: TaskSummary) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const handTask = useHandTask();

  return (task) => {
    handTask(task);
    router.push({ pathname: onOwnTab(IOS_NEW_AGENT_ROUTE), params: { task: task.id } });
  };
}

function useEditDescriptionDoor(): (task: TaskSummary) => void {
  const router = useRouter();

  return (task) => router.push({ pathname: EDIT_DESCRIPTION_ROUTE, params: { task: task.id } });
}

function useHistoryDoor(): (task: TaskSummary) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return useCallback(
    (task) => router.push({ pathname: onOwnTab(HISTORY_ROUTE), params: { id: task.id } }),
    [router, onOwnTab],
  );
}

export function useTaskRowDoors(): TaskRowDoors {
  const history = useHistoryDoor();
  const moveDoor = useMoveTaskDoor();

  return useMemo(() => ({ history, moveDoor }), [history, moveDoor]);
}

function heldWords(agent: Pick<ListedAgent, "turn">): string | undefined {
  const hold = usageHoldOf(agent.turn);

  return hold === undefined ? undefined : usageHoldWords(undefined, hold, Date.now());
}

function standingMenus(
  overview: AskingTaskOverview,
  members: readonly ListedMember[],
  photoOf: (userId: string) => MenuPhotoFile | undefined,
): StandingMenus {
  const { task } = overview;

  return {
    status: {
      label: WORDS.STATUS,
      choices: statusSubmenu(task, overview.askStatus).choices,
    },
    priority: {
      label: WORDS.PRIORITY,
      choices: priorityChoices(task, (taskId, priority) => {
        if (priority !== task.priority) {
          standingPressed(taskId, PRODUCT_STANDING_FIELD.PRIORITY, priority);
        }

        overview.setPriority(taskId, priority);
      }),
    },
    assignee: {
      label: WORDS.ASSIGNEE,
      choices: assigneeChoices(task, members, photoOf, (taskId, assignee) => {
        const userId = assignee?.userId ?? null;

        if (userId !== (task.assignee?.userId ?? null)) {
          standingPressed(taskId, PRODUCT_STANDING_FIELD.ASSIGNEE, userId);
        }

        overview.setAssignee(taskId, assignee);
      }),
    },
  };
}

function priorityChoices(
  task: TaskSummary,
  setPriority: TaskWrites["setPriority"],
): readonly MenuChoice[] {
  return TASK_PRIORITY_ORDER.map((priority) =>
    priorityChoice(priority, {
      on: task.priority === priority,
      onPress: () => setPriority(task.id, priority),
    }),
  );
}

function assigneeChoices(
  task: TaskSummary,
  members: readonly ListedMember[],
  photoOf: (userId: string) => MenuPhotoFile | undefined,
  setAssignee: TaskWrites["setAssignee"],
): readonly MenuChoice[] {
  const assigneeId = task.assignee?.userId;

  return [
    unassignedChoice(NO_ASSIGNEE_WORDS, {
      on: assigneeId === undefined,
      onPress: () => setAssignee(task.id, null),
    }),
    ...members.map((member) =>
      personChoice(member.name, photoOf(member.userId), {
        detail: member.you ? FOLLOWING_WORDS.YOU : member.email,
        on: member.userId === assigneeId,
        onPress: () => setAssignee(task.id, member),
      }),
    ),
  ];
}

function OverviewHead({
  overview,
  onUnderBar,
}: {
  readonly overview: AskingTaskOverview;
  readonly onUnderBar?: ((under: boolean) => void) | undefined;
}) {
  const { task } = overview;
  useStandingDrawnCount(task);
  const pictureOf = useMemberPictures();
  const following = useFollowingChip(task);
  const members = useListedMembers(task.workspaceId);

  const photoOf = useMenuPhotos(
    pictureOf,
    useMemo(() => members.map(({ userId }) => userId), [members]),
  );

  return (
    <TaskHead
      name={task.name}
      onUnderBar={onUnderBar}
      status={task.status}
      priority={task.priority}
      assignee={
        task.assignee === undefined || task.assignee === null
          ? { name: NO_ASSIGNEE_WORDS, nobody: true }
          : {
              name: task.assignee.name,
              id: task.assignee.userId,
              picture: pictureOf(task.assignee.userId),
              nobody: false,
            }
      }
      following={following}
      menus={standingMenus(overview, members, photoOf)}
    />
  );
}

function OverviewOrigin({ overview }: { readonly overview: TaskOverview }) {
  const { task } = overview;
  const held = useTaskOriginTrail(task);
  const stepOf = useWorkspaceStepOf();
  const openLink = useOpenLink(task.workspaceId);
  const from = held?.trail.root?.kind === ORIGIN_ROOT.MESSAGE ? held.trail.root.from : undefined;
  const message = useOriginMessage(from);
  const members = useListedMembers(task.workspaceId);
  const pictureOf = useMemberPictures();

  const requester = taskRequesterOf(
    task,
    (userId) => members.find((member) => member.userId === userId)?.name,
  );

  return (
    <TaskOriginRow
      trail={held?.trail}
      workspace={held === undefined ? undefined : stepOf(held.workspaceId)}
      requester={requester?.name}
      createdAt={task.createdAt}
      message={message}
      picture={pictureOf}
      onOpenLink={openLink}
    />
  );
}

function relationSwipes(
  taskId: string,
  otherId: string,
  kind: TaskRelationKind,
  relations: TaskRelationWrites,
): readonly RowSwipe[] {
  return [
    {
      label: CHANGE_RELATION,
      symbol: GLYPH.RELATIONS,
      choices: TASK_RELATION_ORDER.map((to) => ({
        label: TASK_RELATION_WORDS[to],
        symbol: RELATION_KIND_SYMBOL[to],
        on: to === kind,
        onPress: () => relations.change(taskId, otherId, kind, to),
      })),
    },
    {
      label: REMOVE_RELATION,
      symbol: GLYPH.REMOVE,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => relations.remove(taskId, kind, otherId),
    },
  ];
}

function RelatedTaskRow({
  overview,
  id,
  kind,
  listing,
}: {
  readonly overview: AskingTaskOverview;
  readonly id: string;
  readonly kind: TaskRelationKind;
  readonly listing: RowListing;
}) {
  const openRelation = useOpenRelation();
  const asker = useRowAsker();
  const { task, tasks, relations } = overview;
  const other = tasks.find((each) => each.id === id);
  const relation = relationSwipes(task.id, id, kind, relations);
  const sub = kind === TASK_RELATION_KIND.SUB_TASK;

  const acts =
    other === undefined
      ? undefined
      : rowActs(
          other,
          taskRowLook(other, 0, undefined).unread,
          listing,
          listing.rowAsks(asker),
          openRelation,
        );

  return (
    <RelationRow
      id={id}
      name={other?.name ?? WORDS.UNLISTED_TASK}
      status={other?.status}
      faded={other !== undefined && taskFinished(other)}
      statusMenu={other === undefined ? undefined : statusSubmenu(other, overview.askStatus)}
      relation={sub ? undefined : TASK_RELATION_WORDS[kind]}
      relationMark={
        sub
          ? undefined
          : {
              glyph: RELATION_KIND_SYMBOL[kind],
              attention:
                kind === TASK_RELATION_KIND.BLOCKED_BY &&
                (other === undefined || !taskFinished(other)),
            }
      }
      trailingActions={[
        ...(sub && other !== undefined ? settleSwipes(other, overview.askStatus) : []),
        ...relation,
      ]}
      menu={[relation, ...(acts?.menu ?? [])]}
      question={acts?.question}
    />
  );
}

const RELATION_WORDS = {
  ADD_SUB_TASK: "Add sub-task",
  LINK_SUB_TASK: "Link existing task",
  ADD_RELATION: "Add task relation",
} as const;

function subTasksFinishedWords(finished: number, total: number): string {
  return `${finished} of ${total} sub-tasks finished`;
}

function useRelatedRowsListing(
  overview: TaskOverview,
): Omit<RowListing, "doors" | "rowAsks"> & Pick<TasksListing, "setStatus" | "workingAgents"> {
  const workspace = useTasksWorkspace();
  const { markRead, pin } = useTaskRowWrites();
  const follow = useFollowWrite();
  const members = useListedMembers(workspace?.id);
  const pictureOf = useMemberPictures();

  const menuPhotoOf = useMenuPhotos(
    pictureOf,
    useMemo(() => members.map(({ userId }) => userId), [members]),
  );

  const placing = useTaskPlacing(workspace?.id);
  const readerId = useAppState(selectInboxReader);
  const { setStatus, workingAgents, rename, setPriority, setAssignee, relations } = overview;

  return useMemo(
    () => ({
      workspace,
      markRead,
      pin,
      follow,
      readerId,
      members,
      pictureOf,
      menuPhotoOf,
      placing,
      setStatus,
      workingAgents,
      rename,
      setPriority,
      setAssignee,
      relations,
    }),
    [
      workspace,
      markRead,
      pin,
      follow,
      readerId,
      members,
      pictureOf,
      menuPhotoOf,
      placing,
      setStatus,
      workingAgents,
      rename,
      setPriority,
      setAssignee,
      relations,
    ],
  );
}

function useRelationSections(overview: AskingTaskOverview): ReactElement {
  const openRelation = useOpenRelation();
  const { task, document, tasks } = overview;
  const [subTasksFolded, setSubTasksFolded] = useState(false);

  const quick = useQuickAdd(
    { workspaceId: task.workspaceId, parentTaskId: task.id },
    overview.placing.placeStarted,
  );

  const draft = useRef("");

  const closeQuickAdd = () => {
    draft.current = "";
    quick.close();
  };

  const addSubTask = () => {
    setSubTasksFolded(false);
    quick.open();
  };

  useSubTaskAddAsks(task.id, addSubTask);

  const { listing } = useListingAsks(useRelatedRowsListing(overview), useTaskRowDoors());

  const subTasks = subTasksOf(tasks, task.id);
  const finished = subTaskCount(task, subTasks);

  const sides = [
    {
      kind: TASK_RELATION_KIND.PARENT,
      ids: task.parentTaskId === undefined ? [] : [task.parentTaskId],
    },
    { kind: TASK_RELATION_KIND.BLOCKED_BY, ids: task.blockedBy ?? document?.blockedBy ?? [] },
    { kind: TASK_RELATION_KIND.BLOCKS, ids: task.blocks ?? document?.blocks ?? [] },
  ] as const;

  const related = sides.reduce((sum, { ids }) => sum + ids.length, 0);

  return (
    <>
      <FabricListSection
        title={WORDS.SUB_TASKS}
        foldable={subTasks.length > 0}
        folded={subTasksFolded}
        onFold={(shut) => {
          if (shut && draft.current.trim() === "") closeQuickAdd();
          setSubTasksFolded(shut);
        }}
        progress={
          finished.total === 0
            ? undefined
            : {
                done: finished.finished,
                total: finished.total,
                heard: subTasksFinishedWords(finished.finished, finished.total),
              }
        }
        add={{
          label: RELATION_WORDS.ADD_SUB_TASK,
          acts: [
            { label: WORDS.NEW_SUB_TASK, symbol: GLYPH.ADD, onPress: addSubTask },
            {
              label: RELATION_WORDS.LINK_SUB_TASK,
              symbol: GLYPH.LINK,
              onPress: () => openRelation(task, TASK_RELATION_KIND.SUB_TASK),
            },
          ],
        }}
      >
        <FabricRowForEach data={subTasks} keyOf={(sub) => sub.id}>
          {(sub) => (
            <RelatedTaskRow
              overview={overview}
              id={sub.id}
              kind={TASK_RELATION_KIND.SUB_TASK}
              listing={listing}
            />
          )}
        </FabricRowForEach>
        {fabricQuickAddRows({
          drafting: quick.drafting,
          draft,
          onAdd: quick.add,
          onClose: closeQuickAdd,
          pending: quick.pending,
          note: quick.note,
          maxLength: TASK_BOUNDS.MAX_NAME_CHARS,
          look: LINK_ROW_LOOK.LIST,
        })}
      </FabricListSection>
      {related === 0 ? null : (
        <FabricListSection
          title={WORDS.TASK_RELATIONS}
          count={related}
          add={{
            label: RELATION_WORDS.ADD_RELATION,
            acts: TASK_RELATION_ORDER.filter((kind) => kind !== TASK_RELATION_KIND.SUB_TASK).map(
              (kind) => ({
                label: TASK_RELATION_VERBS[kind].choose,
                symbol: RELATION_KIND_SYMBOL[kind],
                onPress: () => openRelation(task, kind),
              }),
            ),
          }}
        >
          {sides.map(({ kind, ids }) =>
            ids.map((id) => (
              <RelatedTaskRow key={id} overview={overview} id={id} kind={kind} listing={listing} />
            )),
          )}
        </FabricListSection>
      )}
    </>
  );
}

function agentSwipes(
  agent: TaskAgentLine["agent"],
  acts: ReturnType<typeof useAgentRowActs>,
  onArchive: (() => void) | undefined,
): readonly RowSwipe[] {
  if (agent.archivedAt !== undefined) return [unarchiveAct(agent, acts)];

  if (agentAtWork(agent.status)) {
    if (!offersStop(agent)) return [];

    return [
      {
        label: WORDS.STOP,
        symbol: GLYPH.STOP,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => acts.stop(agent.id),
      },
    ];
  }

  if (onArchive === undefined) return [];

  return [
    {
      label: WORDS.ARCHIVE,
      symbol: GLYPH.ARCHIVE,
      tone: ROW_ACTION_TONE.ARCHIVE,
      onPress: onArchive,
    },
  ];
}

function unarchiveAct(
  agent: TaskAgentLine["agent"],
  acts: ReturnType<typeof useAgentRowActs>,
): RowAction {
  return {
    label: WORDS.UNARCHIVE,
    symbol: GLYPH.UNARCHIVE,
    tone: ROW_ACTION_TONE.ARCHIVE,
    onPress: () => acts.unarchive(agent.id),
  };
}

const AGENT_RENAME_WORDS = { TITLE: "Rename agent", ACT: "Rename" } as const;

function agentMenu({
  agent,
  name,
  link,
  acts,
  asking,
  onCopyLink,
}: {
  readonly agent: TaskAgentLine["agent"];
  readonly name: string;
  readonly link: string | undefined;
  readonly acts: ReturnType<typeof useAgentRowActs>;
  readonly asking: { readonly archive: () => void; readonly remove: () => void } | undefined;
  readonly onCopyLink: (link: string) => void;
}): readonly LongPressGroup[] {
  const links: readonly RowAction[] =
    link === undefined
      ? []
      : [
          {
            label: WORDS.COPY_LINK,
            symbol: GLYPH.LINK,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => onCopyLink(link),
          },
          {
            label: VERB.OPEN_IN_BROWSER,
            symbol: GLYPH.OPEN_EXTERNALLY,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => openInSafari(link),
          },
        ];

  const rename: RowAction = {
    label: WORDS.RENAME,
    symbol: GLYPH.RENAME,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: () =>
      askForName({
        title: AGENT_RENAME_WORDS.TITLE,
        act: AGENT_RENAME_WORDS.ACT,
        name,
        onName: (title) => {
          if (title !== "" && title !== name) acts.rename(agent.id, title);
        },
      }),
  };

  const stop: readonly RowAction[] = offersStop(agent)
    ? [
        {
          label: WORDS.STOP,
          symbol: GLYPH.STOP,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => acts.stop(agent.id),
        },
      ]
    : [];

  const archived = agent.archivedAt !== undefined;

  if (asking === undefined) return [links, [rename], archived ? [unarchiveAct(agent, acts)] : stop];

  return [
    links,
    [rename],
    archived
      ? [unarchiveAct(agent, acts)]
      : [
          ...stop,
          {
            label: WORDS.ARCHIVE,
            symbol: GLYPH.ARCHIVE,
            tone: ROW_ACTION_TONE.ARCHIVE,
            onPress: asking.archive,
          },
        ],
    [
      {
        label: WORDS.DELETE,
        symbol: GLYPH.DELETE,
        tone: ROW_ACTION_TONE.DESTRUCTIVE,
        onPress: asking.remove,
      },
    ],
  ];
}

export interface AgentAsking {
  readonly archive: (agentId: string, asker: RowAsker) => void;
  readonly remove: (agent: AgentDeleting, asker: RowAsker) => void;
  readonly question: (agentId: string, asker: RowAsker) => RowQuestion;
}

interface AgentDeleting {
  readonly agentId: string;
  readonly name: string;
  readonly archived: boolean;
}

interface AskedAgent {
  readonly agentId: string;
  readonly asker: RowAsker;
  readonly presented: boolean;
  readonly deleting: StopAgentsWords | undefined;
}

export function useAgentRowAsk(): AgentAsking {
  const acts = useAgentRowActs();
  const [asked, setAsked] = useState<AskedAgent>();
  const archiveAsk = useArchiveAsk(asked?.agentId ?? "");
  const archiveAskNow = useRef(archiveAsk);
  const readOpened = useTasksOpened();
  const tasksOpened = useRef(readOpened);
  const raised = useRef(0);
  const { title, message, act } = archiveAsk.question;

  useEffect(() => {
    archiveAskNow.current = archiveAsk;
    tasksOpened.current = readOpened;
  }, [archiveAsk, readOpened]);

  return useMemo(() => {
    const letGo = () => setAsked((was) => (was === undefined ? was : { ...was, presented: false }));

    return {
      archive: (agentId, asker) => {
        raised.current += 1;
        const mine = raised.current;
        letGo();
        void archiveAskNow.current.ask(agentId).then((stands) => {
          if (stands && raised.current === mine) {
            setAsked({ agentId, asker, presented: true, deleting: undefined });
          }
        });
      },
      remove: ({ agentId, name, archived }, asker) => {
        raised.current += 1;
        const mine = raised.current;
        letGo();
        void tasksOpened.current(agentId).then((opened) => {
          if (raised.current !== mine) return;
          const deleting = deleteAgentWords(name, archived, opened);
          setAsked({ agentId, asker, presented: true, deleting });
        });
      },
      question: (agentId, asker) => {
        if (asked === undefined || asked.agentId !== agentId || asked.asker !== asker) {
          return QUIET_ROW_QUESTION;
        }

        const { deleting } = asked;

        if (deleting !== undefined) {
          return {
            title: deleting.title,
            message: deleting.body,
            act: deleting.verb,
            presented: asked.presented,
            onAct: () => {
              if (!asked.presented) return;
              letGo();
              acts.remove(agentId);
            },
            onDismiss: letGo,
          };
        }

        return {
          title,
          message,
          act,
          presented: asked.presented,
          onAct: () => {
            if (!asked.presented) return;
            const mine = raised.current;
            letGo();
            archiveAskNow.current.answered(
              () => acts.archive(agentId),
              () => {
                if (raised.current === mine) {
                  setAsked({ agentId, asker, presented: true, deleting: undefined });
                }
              },
            );
          },
          onDismiss: letGo,
        };
      },
    };
  }, [acts, asked, title, message, act]);
}

function managerPin(
  agent: ListedAgent,
  pinned: boolean,
  acts: ReturnType<typeof useAgentRowActs>,
): RowAction | undefined {
  if (
    agent.kind !== AGENT_KIND.MANAGER ||
    agent.taskId !== null ||
    agent.archivedAt !== undefined ||
    isChiefOfStaff(agent)
  )
    return undefined;

  return {
    label: pinned ? WORDS.UNPIN : WORDS.PIN,
    symbol: pinned ? GLYPH.UNPIN : GLYPH.PIN,
    tone: ROW_ACTION_TONE.PIN,
    onPress: () => acts.pin(agent.id, !pinned),
  };
}

function useAgentRowParts(agent: ListedAgent, name: string, asking: AgentAsking | undefined) {
  const agentActs = useAgentRowActs();
  const asker = useRowAsker();
  const keeping = useKeeping();
  const workspaces = useWorkspaces();
  const linkStep = linkWorkspaceStep(agent.workspaceId, workspaces);
  const openSettings = useOpenManagerSettings();
  const pinned = useAgentPinned(agent.id);
  const manager = agent.kind === AGENT_KIND.MANAGER;
  const pin = managerPin(agent, pinned, agentActs);

  const asked =
    asking === undefined
      ? undefined
      : {
          archive: () => asking.archive(agent.id, asker),
          remove: () =>
            asking.remove(
              { agentId: agent.id, name, archived: agent.archivedAt !== undefined },
              asker,
            ),
        };

  const link =
    linkStep === undefined
      ? undefined
      : linkOf(
          {
            kind: LINK_DESTINATION.AGENT,
            ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
            agentId: agent.id,
          },
          linkStep,
        );

  return {
    link,
    acts: {
      trailingActions: agentSwipes(
        agent,
        agentActs,
        isChiefOfStaff(agent) ? undefined : asked?.archive,
      ),
      leadingActions: pin === undefined ? undefined : [pin],
      question: asking?.question(agent.id, asker),
      menu: manager
        ? managerMenu({
            agent,
            pinned,
            onSettings: () => openSettings(agent),
            onPin: pin?.onPress,
            onCopyLink: link === undefined ? undefined : () => keeping.copyWords(link),
            onStop: offersStop(agent) ? () => agentActs.stop(agent.id) : undefined,
            onArchive: asked?.archive,
            onUnarchive: () => void agentActs.unarchive(agent.id),
            onDelete: asked?.remove,
          })
        : agentMenu({
            agent,
            name,
            link,
            acts: agentActs,
            asking: asked,
            onCopyLink: keeping.copyWords,
          }),
    },
  };
}

function useManagerPreviewFacts(agent: ListedAgent, name: string) {
  const listedAgents = useAgentsStartedBy(agent.id);

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => listedAgents.map(({ id }) => id), [listedAgents]),
  );

  const waiting = useInboxWaiting(agent.workspaceId).byAgent.get(agent.id) ?? 0;
  const readerId = useAppState(selectInboxReader);
  const workspaces = useWorkspaces();
  const shared = (workspaces.find((each) => each.id === agent.workspaceId)?.memberCount ?? 1) > 1;

  const counts = useMemo(
    () =>
      managerCardCounts({
        managerId: agent.id,
        agents: listedAgents ?? [],
        pullRequests: (pullRequests ?? []).map((each) => ({
          agentId: each.agentId,
          state: each.pullRequest.state,
        })),
        waiting,
      }),
    [agent.id, listedAgents, pullRequests, waiting],
  );

  const by = agent.startedBy;
  const you = by !== undefined && by.userId === readerId;

  return {
    name,
    status: agent.status,
    held: heldWords(agent),
    archived: agent.archivedAt !== undefined,
    runStartedAt: agent.runStartedAt,
    movedAt: agentLastMovedAt(agent),
    model: modelLabel(agent.model),
    startedBy:
      by === undefined || (you && !shared)
        ? undefined
        : { name: by.name, you, at: agent.createdAt },
    counts,
  };
}

const UNNESTED: AgentTreeNest = { depth: 0, fold: undefined, lineage: undefined };

export const MANAGER_ROW_AMONG = {
  MANAGERS: "managers",
  OTHERS: "others",
} as const;

export type ManagerRowAmong = (typeof MANAGER_ROW_AMONG)[keyof typeof MANAGER_ROW_AMONG];

export function ManagerTaskRow({
  agent,
  asking,
  among = MANAGER_ROW_AMONG.OTHERS,
  unread = managerChatUnread(agent),
  nest = UNNESTED,
}: {
  readonly agent: ListedAgent;
  readonly asking: AgentAsking;
  readonly among?: ManagerRowAmong | undefined;
  readonly unread?: boolean | undefined;
  readonly nest?: AgentTreeNest | undefined;
}) {
  const managerNames = useManagerNames();
  const name = managerNames.nameOf(agent);
  const state = shownGlyphState(agent);
  const { link, acts } = useAgentRowParts(agent, name, asking);
  const preview = useManagerPreviewFacts(agent, name);
  const { face } = agent;

  const onDrop = (drop: RowDrop) => layDrop(agent.id, drop);

  if (face === undefined)
    return (
      <TaskAgentRow
        line={{ agent, waiting: 0, pullRequest: undefined }}
        asking={asking}
        onDrop={onDrop}
      />
    );

  return (
    <TaskRow
      id={agent.id}
      name={name}
      agent={{
        kind: KIND_BADGE.MANAGER,
        badged: among === MANAGER_ROW_AMONG.OTHERS,
        face,
        working: state === GLYPH_STATE.WORKING,
        lock: managerLockWords(agent),
      }}
      unread={unread}
      agents={state === GLYPH_STATE.FAILED ? { kind: TASK_AGENTS_STATUS.FAILED } : undefined}
      at={agentLastMovedAt(agent)}
      usageHold={usageHoldOf(agent.turn)}
      link={link}
      {...acts}
      preview={managerPreview({ ...preview, face })}
      onDrop={onDrop}
      agentsFold={nest.fold}
      depth={nest.depth}
      lineage={nest.lineage}
    />
  );
}

function layDrop(agentId: string, drop: RowDrop): void {
  if (drop.texts.length > 0) layOnAgent(agentId, { pasted: drop.texts });

  if (drop.pictures.length + drop.files.length + drop.unreadable === 0) return;

  void readDroppedItems(drop.pictures, drop.files, drop.unreadable).then((read) =>
    layOnAgent(agentId, { read }),
  );
}

function PendingManagerRow({
  agent,
  nest,
}: {
  readonly agent: ListedAgent;
  readonly nest: AgentTreeNest;
}) {
  const managerNames = useManagerNames();
  const name = managerNames.nameOf(agent);

  return (
    <TaskRow
      id={agent.id}
      name={name}
      agent={{ kind: KIND_BADGE.MANAGER, badged: false, face: agent.face, working: true }}
      at={agent.createdAt}
      depth={nest.depth}
      lineage={nest.lineage}
    />
  );
}

export type AgentListLine = {
  readonly agent: ListedAgent;
  readonly unread: boolean;
  readonly needsYou: number;
};

export function AgentListRow({
  line,
  asking,
  nest = UNNESTED,
}: {
  readonly line: AgentListLine;
  readonly asking: AgentAsking;
  readonly nest?: AgentTreeNest | undefined;
}) {
  const { agent } = line;

  if (isPendingManager(agent)) return <PendingManagerRow agent={agent} nest={nest} />;

  return agent.kind === AGENT_KIND.MANAGER && agent.face !== undefined ? (
    <ManagerTaskRow
      agent={agent}
      asking={asking}
      among={MANAGER_ROW_AMONG.MANAGERS}
      unread={line.unread}
      nest={nest}
    />
  ) : (
    <AgentLineRow line={line} asking={asking} nest={nest} />
  );
}

function AgentLineRow({
  line,
  asking,
  nest,
}: {
  readonly line: AgentListLine;
  readonly asking: AgentAsking;
  readonly nest: AgentTreeNest;
}) {
  const { agent, needsYou, unread } = line;
  const openPullRequest = useOpenPullRequest();
  const managerNames = useManagerNames();
  const name = managerNames.nameOf(agent);
  const harness = providerOf(agent.model);
  const state = shownGlyphState(agent);
  const step = useHeldAgentStep(agent.id, agent.status);
  const pullRequest = useAgentPullRequestRow(agent.id)?.pullRequest;
  const { link, acts } = useAgentRowParts(agent, name, asking);
  const platform = useDevicePlatform(agent.mac?.deviceId);
  const placeGlyph = runsOnGlyph({ cloud: agent.machine !== AGENT_MACHINE.DEVICE, platform });

  const onDrop =
    agent.kind === AGENT_KIND.MANAGER ? (drop: RowDrop) => layDrop(agent.id, drop) : undefined;

  const pullRequestMenu: readonly LongPressGroup[] =
    pullRequest === undefined
      ? []
      : [
          [
            {
              label: WORDS.OPEN_PULL_REQUEST,
              symbol: GLYPH.PULL_REQUEST,
              detail: `#${pullRequest.number} · ${pullRequestMarkLabel(pullRequest)}`,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () =>
                openPullRequest({
                  url: pullRequest.url,
                  workspaceId: agent.workspaceId,
                  agentId: agent.id,
                }),
            },
          ],
        ];

  return (
    <TaskRow
      id={agent.id}
      name={name}
      agent={{
        kind: KIND_BADGE.AGENT,
        badged: false,
        harness,
        working: state === GLYPH_STATE.WORKING,
        lock: managerLockWords(agent),
      }}
      unread={unread}
      agents={state === GLYPH_STATE.FAILED ? { kind: TASK_AGENTS_STATUS.FAILED } : undefined}
      pullRequest={pullRequest}
      at={agentLastMovedAt(agent)}
      usageHold={usageHoldOf(agent.turn)}
      link={link}
      {...acts}
      menu={[...pullRequestMenu, ...acts.menu]}
      onDrop={onDrop}
      agentsFold={nest.fold}
      depth={nest.depth}
      lineage={nest.lineage}
      preview={agentPreview({
        name,
        harness,
        face: agent.face,
        status: agent.status,
        held: heldWords(agent),
        task: undefined,
        model: modelLabel(agent.model),
        runsOn: agentRunsOnWords(agent),
        runsOnGlyph: placeGlyph,
        step,
        waiting: needsYou,
        pullRequest,
      })}
    />
  );
}

export const TaskAgentRow = memo(function TaskAgentRow({
  line,
  task,
  named = false,
  asking,
  nest,
  onDrop,
}: {
  readonly line: TaskAgentLine;
  readonly onDrop?: ((drop: RowDrop) => void) | undefined;
  readonly nest?: AgentNest | undefined;
  readonly task?: TaskSummary | undefined;
  readonly named?: boolean | undefined;
  readonly asking?: AgentAsking | undefined;
}) {
  const openPullRequest = useOpenPullRequest();
  const { agent, waiting, pullRequest } = line;
  const step = useHeldAgentStep(agent.id, agent.status);
  const managerNames = useManagerNames();
  const name = managerNames.nameOf(agent);
  const harness = providerOf(agent.model);
  const runsOn = agentRunsOnWords(agent);
  const { acts } = useAgentRowParts(agent, name, asking);

  const platform = useDevicePlatform(agent.mac?.deviceId);
  const placeGlyph = runsOnGlyph({ cloud: agent.machine !== AGENT_MACHINE.DEVICE, platform });

  return (
    <AgentRow
      id={agent.id}
      name={name}
      harness={harness}
      face={agent.face}
      state={shownGlyphState(agent)}
      usageHold={usageHoldOf(agent.turn)}
      runsOn={runsOn}
      runsOnGlyph={placeGlyph}
      depth={nest?.depth}
      fold={nest?.fold}
      started={nest?.started}
      unread={managerChatUnread(agent)}
      task={named ? task?.name : undefined}
      pullRequest={
        pullRequest === undefined
          ? undefined
          : {
              number: pullRequest.number,
              state: pullRequest.state,
              queued: pullRequest.queued,
              additions: pullRequest.additions,
              deletions: pullRequest.deletions,
              onPress: () =>
                openPullRequest({
                  url: pullRequest.url,
                  workspaceId: agent.workspaceId,
                  agentId: agent.id,
                }),
            }
      }
      {...acts}
      onDrop={onDrop}
      preview={agentPreview({
        name,
        harness,
        face: agent.face,
        status: agent.status,
        held: heldWords(agent),
        task: task === undefined ? undefined : { name: task.name, status: task.status },
        model: modelLabel(agent.model),
        runsOn,
        runsOnGlyph: placeGlyph,
        step,
        waiting,
        pullRequest,
      })}
    />
  );
});

type AgentNest = {
  readonly depth: number;
  readonly fold: RowFold | undefined;
  readonly started: StartedAgentsStanding | undefined;
};

function useAgentSection(overview: TaskOverview, asking: AgentAsking): ReactElement {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const newAgent = useNewAgent();
  const { task } = overview;
  const [opened, setOpened] = useState<ReadonlySet<string>>(NONE_OPEN);

  const tree = useMemo(
    () =>
      agentTree(
        overview.agents,
        (line) => line.agent,
        (agentId) => opened.has(agentId),
      ),
    [overview.agents, opened],
  );

  const toggle = (agentId: string) =>
    setOpened((held) => {
      const next = new Set(held);

      if (!next.delete(agentId)) next.add(agentId);

      return next;
    });

  return (
    <FabricListSection
      title={WORDS.AGENTS}
      foldable={overview.agents.length > 0}
      count={overview.agents.length === 0 ? undefined : overview.agents.length}
      add={{
        label: WORDS.NEW_AGENT,
        acts: [
          {
            label: WORDS.NEW_AGENT,
            symbol: GLYPH.ADD,
            onPress: () => newAgent(task),
          },
        ],
      }}
    >
      <FabricRowForEach data={tree} keyOf={({ entry }) => entry.agent.id}>
        {({ entry, depth, started, folded }) => (
          <TaskAgentRow
            line={{
              ...entry,
              waiting: (folded ?? []).reduce((sum, under) => sum + under.waiting, entry.waiting),
            }}
            task={task}
            asking={asking}
            nest={{
              depth,
              fold:
                started === undefined
                  ? undefined
                  : { open: opened.has(entry.agent.id), onToggle: () => toggle(entry.agent.id) },
              started,
            }}
          />
        )}
      </FabricRowForEach>
      {overview.waitingElsewhere === 0 ? null : (
        <LinkRow
          symbol={GLYPH.INBOX}
          label={threadsWaitingWords(overview.waitingElsewhere)}
          tone={LINK_ROW_TONE.ATTENTION}
          onPress={() => router.push(onOwnTab(IOS_CATCH_UP_ROUTE))}
        />
      )}
    </FabricListSection>
  );
}

let archivedUnfolded = false;

function useArchivedSection(overview: TaskOverview, asking: AgentAsking): ReactElement | null {
  const [folded, setFolded] = useState(!archivedUnfolded);

  if (overview.archived.length === 0) return null;

  return (
    <FabricListSection
      title={WORDS.ARCHIVED}
      glyph={GLYPH.ARCHIVE}
      count={overview.archived.length}
      foldable
      folded={folded}
      onFold={(shut) => {
        archivedUnfolded = !shut;
        setFolded(shut);
      }}
    >
      <FabricRowForEach data={overview.archived} keyOf={(line) => line.agent.id}>
        {(line) => <TaskAgentRow line={line} task={overview.task} asking={asking} />}
      </FabricRowForEach>
    </FabricListSection>
  );
}

function PageRow({
  at,
  ...row
}: Pick<ComponentProps<typeof LinkRow>, "label" | "menu" | "onPress"> & {
  readonly at: TaskOverview["pages"][number]["at"];
}) {
  return <LinkRow {...row} symbol={GLYPH.PAGE} detail={provenanceText(at, useMinute())} />;
}

function usePagesSection(overview: TaskOverview): ReactElement | null {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const keeping = useKeeping();
  const { task, pages } = overview;
  const workspaces = useWorkspaces();
  const linkStep = linkWorkspaceStep(task.workspaceId, workspaces);

  if (pages.length === 0) return null;

  const pageMenu = (pageId: string): readonly LongPressGroup[] => {
    if (linkStep === undefined) return [];

    const link = linkOf(
      { kind: LINK_DESTINATION.PAGE, taskId: taskLinkStep(task), pageId },
      linkStep,
    );

    return [
      [
        {
          label: WORDS.COPY_LINK,
          symbol: GLYPH.LINK,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => keeping.copyWords(link),
        },
        {
          label: VERB.OPEN_IN_BROWSER,
          symbol: GLYPH.OPEN_EXTERNALLY,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => openInSafari(link),
        },
      ],
    ];
  };

  return (
    <FabricListSection title={WORDS.PAGES} count={pages.length}>
      <FabricRowForEach data={pages} keyOf={(page) => page.id}>
        {(page) => (
          <PageRow
            at={page.at}
            label={page.title}
            menu={pageMenu(page.id)}
            onPress={() =>
              router.push({
                pathname: onOwnTab("/tasks/page/[id]"),
                params: {
                  id: page.id,
                  task: task.id,
                  workspace: task.workspaceId,
                  version: overview.pagesKept ? "" : String(page.version),
                  title: page.title,
                },
              })
            }
          />
        )}
      </FabricRowForEach>
    </FabricListSection>
  );
}

const DESCRIPTION_FIELD_ID = "description-words";

const COMMENT_WORDS = {
  COMMENT: "Comment",
  heard: (count: number) => countWords(count, TERM.COMMENT),
} as const;

function useReadDescriptionSection(
  overview: TaskOverview,
  body: string,
  onPress: () => void,
): ReactElement {
  const openCommentThread = useOpenCommentThread();
  const openNewComment = useOpenNewComment();
  const openLink = useOpenLink(overview.task.workspaceId);
  const { task } = overview;
  const threads = useTaskComments(task.id);
  const { blocks, whole } = useDescriptionRead(body);
  const shown = whole ? body : descriptionHead(body);

  const onBlocks = threadsOnBlocks(threads, blocks);

  const marked = useMemo(() => wordsMarkedOnBlocks(threads, blocks), [threads, blocks]);

  const files = useMemo(
    () => ({ taskId: task.id, types: overview.document?.fileTypes }),
    [task.id, overview.document?.fileTypes],
  );

  const { pictureSource, videoAt, fileAt } = useDescriptionPictures(shown, files);
  const openThread = (threadId: string) => openCommentThread(task.id, threadId);

  if (blocks.length === 0) {
    return (
      <FabricListSection title={WORDS.DESCRIPTION}>
        <WordsRow
          words={shown}
          repository={task.repository}
          onOpenLink={openLink}
          pictureSource={pictureSource}
          videoAt={videoAt}
          fileAt={fileAt}
          onPressAt={onPress}
        />
      </FabricListSection>
    );
  }

  return (
    <FabricListSection title={WORDS.DESCRIPTION}>
      <FabricRowForEach data={blocks} keyOf={(block) => `${block.from}`}>
        {(block) => {
          const standing = onBlocks.get(block.from) ?? [];
          const oldest = standing[0];

          return (
            <WordsRow
              words={block.drawn}
              repository={task.repository}
              onOpenLink={openLink}
              pictureSource={pictureSource}
              videoAt={videoAt}
              fileAt={fileAt}
              last={block.from === blocks.at(-1)?.from}
              marked={marked.get(block.from)}
              onOpenMarked={openThread}
              onPressAt={onPress}
              menuActions={
                block.quote === undefined
                  ? undefined
                  : [
                      {
                        label: COMMENT_WORDS.COMMENT,
                        symbol: GLYPH.COMMENT,
                        tone: ROW_ACTION_TONE.NEUTRAL,
                        onPress: () =>
                          openNewComment(task.id, {
                            from: block.from,
                            to: block.to,
                            quote: block.quote ?? "",
                          }),
                      },
                    ]
              }
              comments={
                oldest === undefined
                  ? undefined
                  : {
                      count: standing.length,
                      heard: COMMENT_WORDS.heard(standing.length),
                      onOpen: () => openThread(oldest.id),
                    }
              }
            />
          );
        }}
      </FabricRowForEach>
    </FabricListSection>
  );
}

function ReadFailedRow({
  words,
  onRetry,
}: {
  readonly words: string;
  readonly onRetry: () => void;
}) {
  return <FailedReadRow label={words} act={WORDS.TRY_AGAIN} onPress={onRetry} />;
}

const COMMENTS_SHOWN = {
  RESOLVED: "Show resolved comments",
  OPEN: "Show open comments",
} as const;

const REOPEN = "Reopen";

function repliesWords(count: number): string | undefined {
  if (count === 0) return undefined;

  return countWords(count, TERM.REPLY);
}

export function CommentRow({
  thread,
  agents,
  pictureOf,
  onSettle,
}: {
  readonly thread: DescriptionCommentThread;
  readonly agents: ReadonlyMap<string, CommentAgent>;
  readonly pictureOf: PictureOf;
  readonly onSettle: ((thread: DescriptionCommentThread) => void) | undefined;
}) {
  const open = threadOpen(thread);
  const { first, preview, replies } = commentRowLines(thread);
  const writer = first === undefined ? undefined : commentWriter(first, agents, pictureOf);

  return (
    <ListRow
      id={thread.id}
      title={preview}
      task={writer === undefined ? undefined : { name: writer.name, writer }}
      line={open ? INBOX_LINE.SAID : INBOX_LINE.RESOLVED}
      summary={[repliesWords(replies), thread.quote.trim()]
        .filter((part) => part !== undefined && part !== "")
        .join(LINE_PART)}
      done={!open}
      at={thread.updatedAt}
      trailingActions={
        onSettle === undefined
          ? []
          : [
              {
                label: open ? RESOLVE : REOPEN,
                symbol: open ? GLYPH.RESOLVED : GLYPH.RESTORE,
                tone: open ? ROW_ACTION_TONE.DONE : ROW_ACTION_TONE.NEUTRAL,
                onPress: () => onSettle(thread),
              },
            ]
      }
    />
  );
}

function useCommentSection(
  overview: TaskOverview,
  comments: HeldRead<readonly DescriptionCommentThread[]>,
): ReactElement | null {
  const taskId = overview.task.id;
  const threads = heldValue(comments) ?? NO_COMMENTS;
  const pictureOf = useMemberPictures();
  const retry = useTaskCommentsRetry(taskId);
  const settle = useCommentSettle(taskId);
  const [resolvedShown, setResolvedShown] = useState(false);

  const agents = useMemo(
    () => commentAgents([...overview.agents, ...overview.archived]),
    [overview.agents, overview.archived],
  );

  const { open, resolved, listed } = useMemo(() => {
    const openThreads = threads.filter(threadOpen);
    const resolvedThreads = threads.filter((thread) => !threadOpen(thread));

    return {
      open: openThreads,
      resolved: resolvedThreads,
      listed: resolvedShown && resolvedThreads.length > 0 ? resolvedThreads : openThreads,
    };
  }, [threads, resolvedShown]);

  const showingResolved = listed === resolved && resolved.length > 0;

  if (comments.standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <FabricListSection title={WORDS.COMMENTS}>
        <ReadFailedRow words={WORDS.COMMENTS_UNREAD} onRetry={retry} />
      </FabricListSection>
    );
  }

  if (open.length === 0 && resolved.length === 0) return null;

  return (
    <FabricListSection title={WORDS.COMMENTS} count={listed.length}>
      <FabricRowForEach data={listed} keyOf={(thread) => thread.id}>
        {(thread) => (
          <CommentRow
            thread={thread}
            agents={agents}
            pictureOf={pictureOf}
            onSettle={comments.standing === HELD_STANDING.KEPT ? undefined : settle}
          />
        )}
      </FabricRowForEach>
      {resolved.length === 0 ? null : (
        <LinkRow
          symbol={showingResolved ? GLYPH.COMMENT : GLYPH.RESOLVED}
          label={showingResolved ? COMMENTS_SHOWN.OPEN : COMMENTS_SHOWN.RESOLVED}
          detail={showingResolved ? undefined : `${resolved.length}`}
          onPress={() => setResolvedShown(!showingResolved)}
        />
      )}
    </FabricListSection>
  );
}

const DESCRIPTION_DRAWN = {
  NONE: "none",
  READING: "reading",
  WHOLE: "whole",
} as const;

type DescriptionDrawn = (typeof DESCRIPTION_DRAWN)[keyof typeof DESCRIPTION_DRAWN];

function useDetailDescriptionDrawn(taskId: string | undefined): DescriptionDrawn {
  return useDeferredValue<string | null | undefined>(taskId, null) === taskId
    ? DESCRIPTION_DRAWN.WHOLE
    : DESCRIPTION_DRAWN.NONE;
}

function usePushedDescriptionDrawn(held: boolean, stood: boolean): DescriptionDrawn {
  return held || stood ? DESCRIPTION_DRAWN.WHOLE : DESCRIPTION_DRAWN.READING;
}

function InlineDescription({
  overview,
  body,
  chrome,
}: {
  readonly overview: TaskOverview;
  readonly body: string;
  readonly chrome: InlineChrome;
}) {
  const { task } = overview;
  const inline = useInlineDescription(task.id, overview.workspace?.id, body, chrome);
  const openNewComment = useOpenNewComment();
  const { field } = inline;

  const files = useMemo(
    () => ({ taskId: task.id, types: overview.document?.fileTypes }),
    [task.id, overview.document?.fileTypes],
  );

  const media = useDescriptionPictures(body, files);
  const openLink = useOpenLink(task.workspaceId);

  const openCommentThread = useOpenCommentThread();
  const threads = useTaskComments(task.id);

  const comments = useMemo(
    (): DocumentComments => ({
      markdown: body,
      sending: inline.sending,
      threads: threads.filter(threadOpen).flatMap((thread) =>
        thread.anchor === undefined
          ? []
          : [
              {
                at: thread.anchor.from,
                onOpen: () => openCommentThread(task.id, thread.id),
              },
            ],
      ),
      heard: COMMENT_WORDS.heard,
      onBlockComment: (place) => openNewComment(task.id, place),
      marked: threads
        .filter(threadOpen)
        .flatMap((thread) =>
          thread.anchor === undefined || thread.scope !== DESCRIPTION_COMMENT_SCOPE.WORDS
            ? []
            : [{ from: thread.anchor.from, to: thread.anchor.to, id: thread.id }],
        ),
      onOpenMarked: (id) => openCommentThread(task.id, id),
    }),
    [body, inline.sending, threads, openCommentThread, openNewComment, task.id],
  );

  const room = useDockRoom();

  return (
    <>
      {inline.problem === undefined ? null : (
        <FieldRow>
          <NativeProblemLine text={inline.problem} />
        </FieldRow>
      )}
      <FieldRow>
        <DocumentField
          ref={field}
          value={inline.draft}
          onChange={inline.onChange}
          repository={task.repository}
          placeholder={DESCRIPTION_EDIT_WORDS.PLACEHOLDER}
          editable={inline.editable}
          onAtWord={inline.onAtWord}
          fitsWords
          tapsToEdit
          onFocusChange={inline.focused}
          onOpenLink={openLink}
          keepClear={inline.mentions === undefined ? undefined : room}
          media={media}
          comments={comments}
          onComment={(commented) => openNewComment(task.id, commented)}
          testID={DESCRIPTION_FIELD_ID}
        />
      </FieldRow>
    </>
  );
}

function DescriptionPrompt({
  overview,
  onPress,
}: {
  readonly overview: TaskOverview;
  readonly onPress: () => void;
}) {
  const openLink = useOpenLink(overview.task.workspaceId);

  return (
    <WordsRow
      words=""
      placeholder={DESCRIPTION_EDIT_WORDS.PLACEHOLDER}
      repository={overview.task.repository}
      onOpenLink={openLink}
      onPressAt={() => onPress()}
    />
  );
}

function InlineBar({
  chrome,
  children,
}: {
  readonly chrome: InlineChrome;
  readonly children: ReactNode;
}) {
  const editing = useInlineEditing(chrome);

  if (!editing) return children;

  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button accessibilityLabel={WORDS.DONE_EDITING} onPress={chrome.done}>
        <Stack.Toolbar.Label>{WORDS.DONE}</Stack.Toolbar.Label>
        <Stack.Toolbar.Icon {...glyphIcon(GLYPH.CHECK)} />
      </Stack.Toolbar.Button>
    </Stack.Toolbar>
  );
}

function InlineFoot({
  chrome,
  children,
}: {
  readonly chrome: InlineChrome;
  readonly children: ReactNode;
}) {
  return <MentionFoot mentions={useInlineMentions(chrome)}>{children}</MentionFoot>;
}

function InlineSplitView({
  chrome,
  detailBar,
  ...split
}: ComponentProps<typeof TabColumns> & { readonly chrome: InlineChrome }) {
  const editing = useInlineEditing(chrome);

  const bar =
    editing && detailBar !== undefined
      ? {
          ...detailBar,
          acts: undefined,
          menu: undefined,
          action: { label: WORDS.DONE_EDITING, symbol: GLYPH.CHECK, onPress: chrome.done },
        }
      : detailBar;

  return <TabColumns {...split} detailBar={bar} />;
}

function InlineDock({
  chrome,
  children,
}: {
  readonly chrome: InlineChrome;
  readonly children: ReactNode;
}) {
  return <MentionDock mentions={useInlineMentions(chrome)}>{children}</MentionDock>;
}

function OverviewPage({
  overview,
  onRefresh,
  asking,
  drawn,
  chrome,
  onHeadUnderBar,
}: {
  readonly chrome?: InlineChrome | undefined;
  readonly onHeadUnderBar?: ((under: boolean) => void) | undefined;
  readonly overview: AskingTaskOverview;
  readonly onRefresh: () => Promise<void>;
  readonly asking: AgentAsking;
  readonly drawn: DescriptionDrawn;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const openCommentThread = useOpenCommentThread();
  const { task, document } = overview;
  useScreenActivity((workspaces) => taskActivity(task, workspaces));
  useNoteOpened({ kind: SEARCH_FOUND_KIND.TASKS, id: task.id, workspaceId: task.workspaceId });
  const described = drawn === DESCRIPTION_DRAWN.WHOLE;

  const comments = useTaskCommentsRead(task.id);
  const threads = heldValue(comments) ?? NO_COMMENTS;
  const editDoor = useEditDescriptionDoor();

  const inPlace =
    chrome !== undefined && (document?.description.body.length ?? 0) <= INLINE_EDIT_MOST_CHARS;

  const inSheet = () => editDoor(task);

  const bar = useBarRoom();
  const chipPullRequests = useChipPullRequests(task.id);
  const relationSections = useRelationSections(overview);
  const agentSection = useAgentSection(overview, asking);
  const archivedSection = useArchivedSection(overview, asking);
  const pagesSection = usePagesSection(overview);
  const commentSection = useCommentSection(overview, comments);

  const showsRead =
    described &&
    !inPlace &&
    overview.documentRetry === undefined &&
    document !== undefined &&
    document.description.body.trim() !== "";

  const readDescriptionSection = useReadDescriptionSection(
    overview,
    showsRead ? document.description.body : "",
    inSheet,
  );

  const related = new Set(overview.tasks.map((each) => each.id));
  const agents = new Set([...overview.agents, ...overview.archived].map(({ agent }) => agent.id));
  const commented = new Set(threads.map((thread) => thread.id));

  const open = (id: string) => {
    if (related.has(id))
      router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: id })));
    else if (agents.has(id)) router.push(onOwnTab(iosAgentRoute(id)));
    else if (commented.has(id)) openCommentThread(task.id, id);
  };

  return (
    <LinkWorkspace id={task.workspaceId}>
      <PicturesProvider
        owner={PICTURE_OWNER.TASK}
        ownerId={task.id}
        kind={PRODUCT_PICTURE_KIND.DESCRIPTION}
      >
        <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>
          <FabricRowList look={LIST_LOOK.DETAIL} bar={bar} onSelect={open} onRefresh={onRefresh}>
            <FabricListSection>
              <OverviewHead overview={overview} onUnderBar={onHeadUnderBar} />
            </FabricListSection>
            <FabricListSection>
              <OverviewOrigin overview={overview} />
            </FabricListSection>
            {relationSections}
            {agentSection}
            {archivedSection}
            {pagesSection}
            {drawn === DESCRIPTION_DRAWN.NONE ? null : showsRead ? (
              readDescriptionSection
            ) : (
              <FabricListSection title={WORDS.DESCRIPTION}>
                {described && overview.documentRetry !== undefined ? (
                  <ReadFailedRow
                    words={WORDS.DESCRIPTION_UNREAD}
                    onRetry={overview.documentRetry}
                  />
                ) : !described || document === undefined ? (
                  <WordsRowSkeleton heard={WORDS.DESCRIPTION_READING} />
                ) : chrome !== undefined && inPlace ? (
                  <InlineDescription
                    overview={overview}
                    body={document.description.body}
                    chrome={chrome}
                  />
                ) : (
                  <DescriptionPrompt overview={overview} onPress={inSheet} />
                )}
              </FabricListSection>
            )}
            {described ? commentSection : null}
          </FabricRowList>
        </ChipPullRequestsProvider>
      </PicturesProvider>
    </LinkWorkspace>
  );
}

type TasksSearch = { readonly search: string; readonly setSearch: (search: string) => void };

function useTasksScreen({ search, setSearch }: TasksSearch) {
  const read = useTasksListing(search);
  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(read, doors);
  const { refreshTasks } = useInboxActs();
  const viewMenu = useViewMenu(read);

  return { search, setSearch, listing, status, deletion, refreshTasks, viewMenu };
}

function useViewMenu(read: ReadListing): BarMenu {
  const { treeView, treeViewReady, changeTreeView, shared, members } = read;
  const pictureOf = useMemberPictures();

  const photoOf = useMenuPhotos(
    pictureOf,
    useMemo(() => members.map(({ userId }) => userId), [members]),
  );

  return useMemo(
    () =>
      tasksViewMenu({
        view: treeView,
        ready: treeViewReady,
        change: changeTreeView,
        shared,
        members,
        photoOf,
      }),
    [treeView, treeViewReady, changeTreeView, shared, members, photoOf],
  );
}

type TasksScreenState = ReturnType<typeof useTasksScreen>;

function TasksStackList({
  screen,
  hold,
}: {
  readonly screen: TasksScreenState;
  readonly hold: TreeHold;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const pushed = useOwnTab() !== IOS_TAB.TASKS;
  const appSidebar = useAppSidebar();
  const ownBar = !pushed && !appSidebar;
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const account = useAccountBarItem();
  const pageLead = useDetailColumnBar(undefined).lead ?? [];
  const { search, setSearch, listing, refreshTasks, viewMenu } = screen;
  const { field, placement } = useListSearchField(search, setSearch);
  useSurfaceOpen(pushed ? PRODUCT_SURFACE.TASKS : undefined);

  return (
    <>
      <Stack.Screen
        options={{ title: TASKS_TITLE, headerShown: true, headerLargeTitleEnabled: ownBar }}
      >
        <Stack.SearchBar
          ref={field}
          placeholder={SEARCH_TASKS}
          placement={placement}
          {...TAB_ROOT_SEARCH}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      </Stack.Screen>
      {ownBar ? <SwitcherBarLead switcher={switcher} /> : null}
      {appSidebar && !pushed ? <StackBarLead lead={pageLead} /> : null}
      <Stack.Toolbar placement="right">
        {pushed ? null : railSwitcher}
        {stackBarMenu(viewMenu)}
        {ownBar ? account : null}
      </Stack.Toolbar>
      <Screen>
        <TasksTree
          listing={listing}
          hold={hold}
          look={LIST_LOOK.PLAIN}
          search={search}
          onSelect={(id) =>
            router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: id })))
          }
          onRefresh={refreshTasks}
        />
      </Screen>
    </>
  );
}

type TaskDetailDoors = Pick<TasksListing, "setStatus" | "askDelete">;

type TaskDetail = {
  readonly detail: ReactNode;
  readonly detailBar: ColumnBar | undefined;
};

const NO_STATUS_DOORS = { setStatus: () => undefined, workingAgents: () => 0 } as const;

function timedStatusDoors(
  overview: TaskOverview,
): Pick<TaskOverview, "setStatus" | "workingAgents"> {
  return {
    workingAgents: overview.workingAgents,
    setStatus: (taskId, status, stopAgents) => {
      if (status !== overview.task.status) {
        standingPressed(taskId, PRODUCT_STANDING_FIELD.STATUS, status);
      }

      overview.setStatus(taskId, status, stopAgents);
    },
  };
}

function TaskReadOnOpen({ task }: { readonly task: TaskSummary }) {
  useTaskReadOnOpen(task);

  return null;
}

function useTaskDetail(
  selected: string | undefined,
  doors: TaskDetailDoors,
  chrome: InlineChrome,
): TaskDetail {
  const newAgent = useNewAgent();
  const openRelation = useOpenRelation();
  const moveDoor = useMoveTaskDoor();
  const held = useTaskOverview(selected);
  const { setStatus, askDelete } = doors;
  const overview = held === undefined ? undefined : withAskStatus(held, setStatus);
  const history = useHistoryDoor();
  const editDoor = useEditDescriptionDoor();
  const asking = useAgentRowAsk();
  const keeping = useKeeping();
  const { refreshTasks } = useInboxActs();
  const drawn = useDetailDescriptionDrawn(overview?.task.id);
  useSurfaceOpen(selected === undefined ? undefined : PRODUCT_SURFACE.TASK, selected);

  const detail =
    overview !== undefined ? (
      <InlineFoot chrome={chrome}>
        <TaskReadOnOpen task={overview.task} />
        <HostedPage>
          <OverviewPage
            key={overview.task.id}
            overview={overview}
            onRefresh={refreshTasks}
            asking={asking}
            drawn={drawn}
            chrome={chrome}
          />
        </HostedPage>
      </InlineFoot>
    ) : selected === undefined ? (
      <NoSelection title={noSelectionWords(TERM.TASK)} />
    ) : (
      <TaskMissing taskId={selected} />
    );

  const detailBar =
    overview === undefined
      ? undefined
      : (() => {
          const acts = taskActs(overview.task, { newAgent });

          return {
            acts,
            menu: menuWithout(
              taskMenu(overview, {
                askDelete,
                copyWords: keeping.copyWords,
                history,
                editDescription: editDoor,
                openRelation,
                moveDoor,
              }),
              acts,
            ),
            path: {
              path: taskPath(overview.task, overview.workspace),
              status: overview.task.status,
            },
          };
        })();

  return { detail, detailBar };
}

function tasksListColumn(
  screen: TasksScreenState,
  hold: TreeHold,
  selected: string | undefined,
  select: (id: string) => void,
) {
  const { search, setSearch, listing, refreshTasks, viewMenu } = screen;

  return {
    chosen: selected !== undefined,
    view: (
      <TasksTree
        listing={listing}
        hold={hold}
        look={LIST_LOOK.PLAIN}
        search={search}
        selected={selected}
        onSelect={select}
        onRefresh={refreshTasks}
      />
    ),
    bar: {
      title: TASKS_TITLE,
      menu: viewMenu,
      search: { placeholder: SEARCH_TASKS, text: search, onChange: setSearch },
    },
  };
}

function TasksSplitScreen({
  selected,
  select,
  screen,
  hold,
}: {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly screen: TasksScreenState;
  readonly hold: TreeHold;
}) {
  const chrome = useInlineChrome();
  const { detail, detailBar } = useTaskDetail(selected, screen.listing, chrome);
  const list = tasksListColumn(screen, hold, selected, select);

  const first = useListColumn(list);
  const firstDetailBar = useDetailColumnBar(detailBar);
  const build = useSplitBuild();

  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: TASKS_TITLE }} />
      <InlineSplitView
        build={build}
        {...first}
        detail={detail}
        detailBar={firstDetailBar}
        chrome={chrome}
      />
    </>
  );
}

export function TasksListScreen() {
  const sizeClass = useWindowSizeClass();
  const appSidebar = useAppSidebar();
  const { selected, select } = useSplitSelection(SPLIT_TAB.TASKS, appSidebar);
  const [search, setSearch] = useState("");
  const screen = useTasksScreen({ search, setSearch });
  const hold = useTreeHold();

  return (
    <SectionIconAsking>
      {sizeClass === WINDOW_SIZE_CLASS.REGULAR && !appSidebar ? (
        <TasksSplitScreen selected={selected} select={select} screen={screen} hold={hold} />
      ) : (
        <TasksStackList screen={screen} hold={hold} />
      )}
      <StatusQuestionAsk question={screen.status} />
      <StatusQuestionAsk question={screen.deletion} />
    </SectionIconAsking>
  );
}

function numberedIn(id: string, workspace: string | undefined): boolean {
  return (
    workspace !== undefined &&
    taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: id }) !== undefined
  );
}

const TASK_SURFACES = [SURFACE_KIND.TASK] as const;

function TaskBar(bar: { readonly menu: BarMenu; readonly onNewAgent: () => void }) {
  const { menu, onNewAgent } = useSteady(bar);

  const items = useMemo(
    () => [
      stackBarMenu(menu, "menu"),
      <Stack.Toolbar.Button
        key="new-agent"
        icon={glyphSymbol(GLYPH.AGENT)}
        accessibilityLabel={WORDS.NEW_AGENT}
        onPress={onNewAgent}
      >
        {WORDS.NEW_AGENT}
      </Stack.Toolbar.Button>,
    ],
    [menu, onNewAgent],
  );

  return <Stack.Toolbar placement="right">{items}</Stack.Toolbar>;
}

export function TaskScreen() {
  const { id, workspace } = useLocalSearchParams<{ id: string; workspace?: string }>();
  const router = useRouter();
  const colors = useColors();
  const found = useFoundTask(id, workspace);
  const pushStarted = usePushStarted();
  const held = useTaskOverview(found.taskId, pushStarted);

  const statusDoors = useMemo(
    () => (held === undefined ? NO_STATUS_DOORS : timedStatusDoors(held)),
    [held],
  );

  const { setStatus, question } = useStatusAsk(statusDoors);

  const overview = held === undefined ? undefined : withAskStatus(held, setStatus);
  const { remove } = useTaskWrites();
  const deletion = useDeleteAsk(remove, () => router.back());
  const newAgent = useNewAgent();
  const openRelation = useOpenRelation();
  const moveDoor = useMoveTaskDoor();
  const { refreshTasks } = useInboxActs();
  const asking = useAgentRowAsk();
  const keeping = useKeeping();
  const history = useHistoryDoor();
  const editDoor = useEditDescriptionDoor();

  const chrome = useInlineChrome();
  const [headUnder, setHeadUnder] = useState(false);

  const menu =
    overview === undefined
      ? undefined
      : taskMenu(overview, {
          askDelete: deletion.askDelete,
          copyWords: keeping.copyWords,
          history,
          editDescription: editDoor,
          openRelation,
          moveDoor,
        });

  const handing = numberedIn(id, workspace) ? found.taskId : id;
  const handed = useHandToSplit(SPLIT_TAB.TASKS, handing) && handing !== undefined;
  useSurfaceOpen(handed || handing === undefined ? undefined : PRODUCT_SURFACE.TASK, handing);
  useOpenDrawnCount(handed ? undefined : PRODUCT_SURFACE.TASK, held !== undefined);
  const stood = usePushStood();
  const drawn = usePushedDescriptionDrawn(held?.document !== undefined, stood);
  const described = held?.document !== undefined;

  const taskOpenDrawn = useScreenOpenSpan(
    taskOpenTiming({
      routeId: id,
      taskId: handing,
      handed,
      document: described ? { live: held.documentLive } : undefined,
    }),
  );

  useEffect(() => {
    if (!described) return;
    const frame = requestAnimationFrame(taskOpenDrawn);

    return () => cancelAnimationFrame(frame);
  }, [described, taskOpenDrawn]);

  const title =
    overview === undefined
      ? ""
      : headUnder
        ? overview.task.name
        : taskPath(overview.task, overview.workspace).join(PATH_PART);

  const barOptions = useMemo(
    () => ({
      headerBackTitle: TASKS_TITLE,
      title,
      headerTitleStyle: headUnder
        ? { ...BAR_TITLE.SCREEN, color: colors.TEXT }
        : { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
    }),
    [title, headUnder, colors],
  );

  return (
    <>
      <Stack.Screen options={barOptions} />
      <InlineBar chrome={chrome}>
        {menu === undefined || overview === undefined ? null : (
          <TaskBar menu={menu} onNewAgent={() => newAgent(overview.task)} />
        )}
      </InlineBar>
      <InlineDock chrome={chrome}>
        <FocusedPlaceholderScope surfaces={TASK_SURFACES}>
          {overview !== undefined ? (
            <OverviewPage
              overview={overview}
              onRefresh={refreshTasks}
              asking={asking}
              drawn={drawn}
              chrome={chrome}
              onHeadUnderBar={setHeadUnder}
            />
          ) : (
            <Screen>
              <TaskMissing taskId={id} workspace={workspace} />
            </Screen>
          )}
        </FocusedPlaceholderScope>
      </InlineDock>
      {handed || !stood || overview === undefined ? null : <TaskReadOnOpen task={overview.task} />}
      <StatusQuestionAsk question={question} />
      <StatusQuestionAsk question={deletion.question} />
    </>
  );
}
