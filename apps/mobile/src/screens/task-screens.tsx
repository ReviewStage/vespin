import { agentAtWork, offersStop } from "@repo/features/agent-status";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentStatus,
  type ListedAgent,
} from "@repo/features/agent-wire";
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
import type { DmRow } from "@repo/features/dms-list-model";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import {
  ADD_TASK,
  AUTOMATIONS_ROW,
  type HomeGroups,
  homeGroups,
  UNREAD_HEAD,
  UNREAD_RUN,
  type UnreadRun,
} from "@repo/features/home-groups-model";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import {
  INBOX_LINE,
  INBOX_READ_MARK,
  MARK_ALL_READ,
  threadsWaitingWords,
} from "@repo/features/inbox-list-model";
import {
  iosAgentRoute,
  iosAppRouteOf,
  iosRepositoryPullRequestRoute,
} from "@repo/features/ios-app-links";
import { taskActivity } from "@repo/features/ios-system-activity";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  linkWorkspaceStep,
  pullRequestAddressOf,
  readLink,
  taskLinkStep,
  taskNumberOf,
} from "@repo/features/link-grammar";
import { managerCardCounts } from "@repo/features/manager-overview-model";
import { agentName, modelLabel, providerOf } from "@repo/features/model-label";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import {
  agentLastMovedAt,
  agentRunsOnWords,
  agentTree,
  type StartedAgentsStanding,
  TASK_AGENTS_STATUS,
} from "@repo/features/task-agents-model";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import {
  CHANGE_REPOSITORY,
  CHOOSE_REPOSITORY,
  NO_REPOSITORY,
  subTaskCount,
  subTasksOf,
  taskFinished,
} from "@repo/features/task-list-model";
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
  NO_REPOSITORY_KEY,
  TASK_ROW_FACE,
  TASK_TREE_GROUP,
  type TaskBranch,
  type TaskRowFace,
  type TaskTree,
  type TaskTreeGroup,
  taskBranches,
  taskRowLook,
} from "@repo/features/task-tree-model";
import {
  TASK_PRIORITY_ORDER,
  TASK_RELATION_KIND,
  TASK_STATUS,
  type TaskRelationKind,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  deleteAgentWords,
  REPOSITORY_TOP_WORDS,
  repositoryPageUrl,
  type StopAgentsWords,
} from "@repo/features/tasks-model";
import { TASKS_READ, type TasksView } from "@repo/features/tasks-view";
import { provenanceText } from "@repo/features/time-format";
import {
  CHIEF_OF_STAFF_WORDS,
  countWords,
  NO_RESULTS_HINT,
  noneYetWords,
  noResultsForWords,
  noSelectionWords,
  readFailedWords,
  readingWords,
  TERM,
  VERB,
} from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { managerChatUnread } from "@repo/features/workspace-managers-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectInboxReader, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import {
  AddRow,
  AGENT_ROW_STATE,
  AgentRow,
  type AgentRowState,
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
  type Face,
  FailedReadRow,
  FieldRow,
  GLYPH,
  type Glyph,
  glyphIcon,
  glyphSymbol,
  isMenuEntry,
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
  NoSelection,
  PATH_PART,
  PartedSections,
  ProblemLine,
  personChoice,
  priorityChoice,
  QUIET_ROW_QUESTION,
  RelationRow,
  ROW_ACTION_TONE,
  type RowAction,
  type RowAsker,
  RowDisclosure,
  type RowFold,
  RowForEach,
  RowList,
  type RowQuestion,
  type RowSubmenu,
  type RowSwipe,
  repositoryChoice,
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
  TaskRow,
  TRY_AGAIN_WORDS,
  taskPreview,
  unassignedChoice,
  useColors,
  useDockRoom,
  useMinute,
  useRowAsker,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  WORDS_KIND,
  WordsRow,
  WordsRowSkeleton,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  type ComponentProps,
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAgentPinned } from "../agents/agent-pins-drawn.js";
import { CHANGE_FACE, type FaceAsk, FaceAsking, useFaceAsk } from "../agents/face-ask.js";
import { useAgentRowActs, useHeldAgentStep } from "../agents/use-agent.js";
import { useArchiveAsk } from "../agents/use-agent-actions.js";
import { useMarkManagerRead, useWorkspaceManagers } from "../agents/use-managers.js";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useWholeListRead } from "../host/host-provider.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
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
import { openInSafari, useOpenLink } from "../open-link.js";
import { usePushStarted, usePushStood } from "../push-stood.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { TAB_ROOT_SEARCH, useListSearchField } from "../search-field.js";
import { SettingsBarButton, useRailSwitcher } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { SidebarTasksContext } from "../sidebar-tasks.js";
import { TabColumns } from "../split-columns.js";
import {
  landOn,
  SPLIT_TAB,
  useHandings,
  useHandToSplit,
  useLanded,
  useSplitSelection,
} from "../split-route.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useTabDrawnCount } from "../tab-drawn.js";
import { useOnOwnTab } from "../tab-route.js";
import { useHandTask } from "../tasks/handed-task.js";
import {
  type SectionIconAsk,
  SectionIconAsking,
  useSectionIconAsk,
} from "../tasks/section-icon-ask.js";
import { standingPressed, useStandingDrawnCount } from "../tasks/standing-drawn.js";
import { useAgentPullRequestsOf, useAgentWindow } from "../tasks/task-windows.js";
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
import { useLinkStandings } from "../tasks/use-link-standings.js";
import type { TaskRelationWrites } from "../tasks/use-relations.js";
import { useDevicePlatform } from "../tasks/use-start.js";
import {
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
  useTasksListKept,
  useTasksReadStatus,
  useTasksWorkspace,
  useTaskWrites,
  useWaiting,
} from "../tasks/use-tasks.js";
import { PicturesProvider } from "../use-pictures.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import {
  type ChiefStartsWork,
  COMPOSE_FLOATS,
  NewTaskFloats,
  useChiefStartsWork,
  useComposeAction,
  useDetailColumnBar,
  useListColumn,
  useSplitBuild,
} from "./app-sidebar.js";
import { useOpenCommentThread, useOpenNewComment } from "./comment-screens.js";
import { DESCRIPTION_EDIT_WORDS, EDIT_DESCRIPTION_ROUTE } from "./description-edit-screens.js";
import { useFollowingChip } from "./following-screens.js";
import { HISTORY_ROUTE } from "./history-screens.js";
import { useMoveTaskDoor } from "./move-screens.js";
import { type OpenRelation, RELATION_KIND_SYMBOL, useOpenRelation } from "./relation-screens.js";
import { TaskMissing } from "./task-missing.js";
import { tasksViewMenu } from "./tasks-view-menu.js";

const TASKS_TITLE = { HOME: "Home", TASKS: "Tasks" } as const;

function useHomeStands(): boolean {
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;

  return compact && !APP_SIDEBAR;
}

function useTasksTitle(): string {
  return useHomeStands() ? TASKS_TITLE.HOME : TASKS_TITLE.TASKS;
}

const READING_TASKS = readingWords(TERM.TASK.many);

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
  CREATED_BY: "Created by",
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
  DESCRIPTION_READING: readingWords("the description"),
  COMMENTS_UNREAD: readFailedWords("the comments"),
  DELETE: "Permanently delete",
  NO_TASKS: "No tasks",
  UNLISTED_TASK: "Task",
  STOP: "Stop",
  ARCHIVE: "Archive",
  UNARCHIVE: "Unarchive",
  ARCHIVED: "Archived",
} as const;

const STATUS_ORDER: readonly TaskStatus[] = [
  TASK_STATUS.BACKLOG,
  TASK_STATUS.TODO,
  TASK_STATUS.IN_PROGRESS,
  TASK_STATUS.DONE,
  TASK_STATUS.CANCELED,
];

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
    .then(() => buzz(BUZZ.SUCCESS))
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
    choices: STATUS_ORDER.map((status) =>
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

function repositorySubmenu(task: TaskSummary, placing: TaskPlacing): RowSubmenu | undefined {
  const current = task.repository ?? null;

  const listed =
    current === null || placing.repositories.includes(current)
      ? placing.repositories
      : [current, ...placing.repositories];

  if (listed.length === 0) return undefined;

  return {
    label: current === null ? CHOOSE_REPOSITORY : CHANGE_REPOSITORY,
    symbol: GLYPH.REPOSITORY,
    choices: listed.map((repository) =>
      repositoryChoice(repository, placing.repositoryPictureOf(repository), {
        on: repository === current,
        onPress: () => {
          if (repository !== current) placing.setRepository(task.id, repository);
        },
      }),
    ),
    actions:
      current === null
        ? []
        : [
            {
              label: NO_REPOSITORY,
              symbol: GLYPH.NO_REPOSITORY,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => placing.setRepository(task.id, null),
            },
          ],
  };
}

function placingSubmenus(task: TaskSummary, placing: TaskPlacing): readonly RowSubmenu[] {
  return [sectionSubmenu(task, placing), repositorySubmenu(task, placing)].filter(
    (submenu): submenu is RowSubmenu => submenu !== undefined,
  );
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

function rowSubmenuOf(menu: BarMenu): RowSubmenu | undefined {
  if (menu.disabled === true) return undefined;

  const groups = menu.groups ?? [];

  const within = [
    ...(menu.submenus ?? []),
    ...groups.flatMap((group) => group.items.filter(isMenuEntry)),
  ];

  return {
    label: menu.label,
    symbol: menu.symbol,
    choices: [...menu.choices, ...groups.flatMap((group) => group.choices ?? [])],
    submenus: within.flatMap((submenu) => present(rowSubmenuOf(submenu))),
    actions: rowActions(menu.actions),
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
    submenus: [
      relationSubmenu(task, openRelation),
      ...moveTo.filter(isRowSubmenu),
      ...present(repositorySubmenu(task, listing.placing)),
    ],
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

export function TaskListRow({
  task,
  listing,
  fold,
  keyed,
}: {
  readonly task: TaskSummary;
  readonly listing: TasksListing;
  readonly fold?: RowFold | undefined;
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
      needsYou={look.waiting}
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
      fold={fold}
    />
  );
}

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
  const branches = useMemo(() => taskBranches(rows), [rows]);

  return (
    <RowForEach data={branches} keyOf={(branch) => branch.row.task.id}>
      {(branch) => <TaskBranchRows branch={branch} listing={listing} parents={parents} />}
    </RowForEach>
  );
}

function TaskBranchRows({
  branch,
  listing,
  parents,
}: {
  readonly branch: TaskBranch;
  readonly listing: TasksListing;
  readonly parents: OpenedParents;
}) {
  const { task } = branch.row;

  if (branch.branches.length === 0) {
    return <TaskListRow task={task} listing={listing} keyed={false} />;
  }

  const open = parents.opened.has(task.id);
  const toggle = () => parents.toggle(task.id);

  return (
    <RowDisclosure
      open={open}
      onOpenChange={(asked) => {
        if (asked !== open) toggle();
      }}
      label={
        <TaskListRow
          task={task}
          listing={listing}
          keyed={false}
          fold={{ open, onToggle: toggle }}
        />
      }
    >
      {branch.branches.map((under) => (
        <TaskBranchRows
          key={under.row.task.id}
          branch={under}
          listing={listing}
          parents={parents}
        />
      ))}
    </RowDisclosure>
  );
}

const SECTION_MENU_WORDS = {
  NEW_TASK: "New task",
  RENAME_SECTION: "Rename section",
  DELETE_SECTION: "Delete section",
  OPEN_ON_GITHUB: "Open on GitHub",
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

function keepAtTopAct(repository: string, placing: TaskPlacing): RowAction {
  const kept = placing.pinnedRepositories.includes(repository);

  return {
    label: kept ? REPOSITORY_TOP_WORDS.STOP : REPOSITORY_TOP_WORDS.KEEP,
    symbol: kept ? GLYPH.STOP_KEEPING_AT_TOP : GLYPH.KEEP_AT_TOP,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: () => placing.pinRepository(repository, !kept),
  };
}

type GroupMenuDoors = {
  readonly listing: TasksListing;
  readonly newTaskIn: (sectionId: string) => void;
  readonly askIcon: SectionIconAsk | undefined;
};

function groupMenu(group: TaskTreeGroup, doors: GroupMenuDoors): readonly LongPressGroup[] {
  const { listing, newTaskIn, askIcon } = doors;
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
      [
        {
          label: SECTION_MENU_WORDS.NEW_TASK,
          symbol: GLYPH.NEW_TASK,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => newTaskIn(section.id),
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

  if (group.kind === TASK_TREE_GROUP.REPOSITORY && group.key !== NO_REPOSITORY_KEY) {
    return [
      [
        keepAtTopAct(group.key, placing),
        {
          label: SECTION_MENU_WORDS.OPEN_ON_GITHUB,
          symbol: GLYPH.OPEN_EXTERNALLY,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => openInSafari(repositoryPageUrl(group.key)),
        },
      ],
      read,
    ];
  }

  return [read];
}

function useNewTaskIn(): (sectionId: string) => void {
  const router = useRouter();

  return (sectionId) => router.push({ pathname: "/start-task", params: { section: sectionId } });
}

function useNewTaskInRepository(): (repository: string) => void {
  const router = useRouter();

  return (repository) => router.push({ pathname: "/start-task", params: { repository } });
}

function groupAddTask(
  group: TaskTreeGroup,
  newTaskIn: (sectionId: string) => void,
  newTaskInRepository: (repository: string) => void,
): (() => void) | undefined {
  if (group.title === undefined) return undefined;

  if (group.kind === TASK_TREE_GROUP.SECTION) return () => newTaskIn(group.key);

  if (group.kind === TASK_TREE_GROUP.REPOSITORY && group.key !== NO_REPOSITORY_KEY) {
    return () => newTaskInRepository(group.key);
  }

  return undefined;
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
  viewOptions,
}: {
  readonly listing: TasksListing;
  readonly hold: TreeHold;
  readonly count: number;
  readonly foldable: boolean;
  readonly viewOptions?: RowSubmenu | undefined;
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

  const menu = [
    ...(act === undefined ? [] : [[{ ...act, tone: ROW_ACTION_TONE.NEUTRAL }]]),
    ...(viewOptions === undefined ? [] : [[viewOptions]]),
  ];

  return (
    <ListSection
      title={listing.tree.tasksHead}
      menu={menu.length === 0 ? undefined : menu}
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
  readonly unread: readonly UnreadRun<ListedAgent>[];
  readonly listing: TasksListing;
  readonly hold: TreeHold;
}) {
  const asking = useAgentRowAsk();
  const markManagerRead = useMarkManagerRead();

  const markAllRead = () => {
    for (const run of unread) {
      if (run.kind === UNREAD_RUN.MANAGER) markManagerRead(run.agent.id);
      else {
        for (const { task } of run.rows) {
          if (listing.lookOf(task).unread) listing.markRead(task.id, false);
        }
      }
    }
  };

  const count = unread.reduce(
    (sum, run) => sum + (run.kind === UNREAD_RUN.MANAGER ? 1 : run.rows.length),
    0,
  );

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
      {unread.map((run, at) =>
        run.kind === UNREAD_RUN.MANAGER ? (
          <ManagerTaskRow key={run.agent.id} agent={run.agent} asking={asking} />
        ) : (
          <FoldedRows key={at} rows={run.rows} listing={listing} parents={treeParents(hold)} />
        ),
      )}
    </ListSection>
  );
}

function AutomationsRowSection() {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return (
    <ListSection>
      <LinkRow
        symbol={GLYPH.AUTOMATION}
        label={AUTOMATIONS_ROW}
        look={LINK_ROW_LOOK.HOME}
        onPress={() => router.push(onOwnTab(AUTOMATIONS_ROUTE))}
      />
    </ListSection>
  );
}

function GroupSection({
  group,
  listing,
  hold,
}: {
  readonly group: TaskTreeGroup;
  readonly listing: TasksListing;
  readonly hold: TreeHold;
}) {
  const newTaskIn = useNewTaskIn();
  const newTaskInRepository = useNewTaskInRepository();
  const askIcon = useSectionIconAsk();

  const headed = group.title !== undefined;
  const addTask = groupAddTask(group, newTaskIn, newTaskInRepository);
  const home = useHomeStands();

  return (
    <ListSection
      menu={headed ? groupMenu(group, { listing, newTaskIn, askIcon }) : undefined}
      title={group.title}
      glyph={headed ? groupHeadGlyph(group) : undefined}
      glyphColor={
        group.kind === TASK_TREE_GROUP.SECTION ? sectionGlyphColor(group.icon) : undefined
      }
      emoji={group.kind === TASK_TREE_GROUP.SECTION ? sectionEmoji(group.icon) : undefined}
      repository={headPicture(group)}
      leadColumn={LEAD_COLUMN.TASK}
      look={SECTION_LOOK.GROUP}
      count={group.rows.length}
      foldable={headed && group.rows.length > 0}
      folded={headed && hold.folded(group)}
      onFold={(shut) => hold.setFolded(group, shut)}
      onDropLink={headed ? dropOnto(group, listing) : undefined}
      add={!home && addTask !== undefined ? headerAdd(group, addTask) : undefined}
    >
      <FoldedRows rows={group.rows} listing={listing} parents={treeParents(hold)} />
      {!home || addTask === undefined ? null : <AddRow label={ADD_TASK} onPress={addTask} />}
    </ListSection>
  );
}

function notRead(
  read: TasksView["listStatus"],
  onRefresh: () => Promise<void>,
  kept = false,
): ReactElement | undefined {
  if (read === TASKS_READ.READY) return undefined;

  if (read === TASKS_READ.FAILED) {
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

  if (kept) return undefined;

  return <EmptyState title={READING_TASKS} symbol={GLYPH.TASK} loading />;
}

const NO_MANAGERS: readonly ListedAgent[] = [];

function useHomeGroups(tree: TaskTree, managers: readonly ListedAgent[]): HomeGroups<ListedAgent> {
  const home = useHomeStands();

  return useMemo(
    () => (home ? homeGroups({ tree, managers }) : { unread: [], tree, managers }),
    [home, tree, managers],
  );
}

function shownRowIds(rows: TaskTreeGroup["rows"], hold: TreeHold): readonly string[] {
  const open: boolean[] = [];

  return rows.flatMap((row) => {
    const shown = row.depth === 0 || open[row.depth - 1] === true;
    open[row.depth] = shown && hold.opened.has(row.task.id);

    return shown ? [row.task.id] : [];
  });
}

function unreadIds(home: HomeGroups<ListedAgent>, hold: TreeHold): readonly string[] {
  return home.unread.flatMap((run) =>
    run.kind === UNREAD_RUN.MANAGER ? [run.agent.id] : shownRowIds(run.rows, hold),
  );
}

function unreadTaskIds(home: HomeGroups<ListedAgent>): readonly string[] {
  return home.unread.flatMap((run) =>
    run.kind === UNREAD_RUN.ROWS ? run.rows.map((row) => row.task.id) : [],
  );
}

function newAboveKeys(home: HomeGroups<ListedAgent>, tree: TaskTree): readonly string[] {
  return [
    ...home.unread.flatMap((run) => (run.kind === UNREAD_RUN.MANAGER ? [run.agent.id] : [])),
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

  return [...(hold.unreadFolded ? [] : unreadIds(home, hold)), ...groups];
}

function treeEmpty(tree: TaskTree): boolean {
  return treeGroups(tree).every((group) => group.rows.length === 0);
}

function useTasksFirstLoaded(workspaceId: string | undefined, loaded: boolean): boolean {
  const [latched, setLatched] = useState<{ readonly workspaceId: string | undefined }>();
  const held = latched !== undefined && latched.workspaceId === workspaceId;

  if (loaded && !held) setLatched({ workspaceId });

  return held || loaded;
}

function useTreeNewAbove(
  home: HomeGroups<ListedAgent>,
  workspaceId: string | undefined,
  firstLoaded: boolean,
  hold: TreeHold,
) {
  return useMemo(
    () => ({
      keys: newAboveKeys(home, home.tree),
      rising: unreadTaskIds(home),
      shown: shownTaskIds(home, hold),
      narrowing: [workspaceId, firstLoaded],
    }),
    [home, hold, workspaceId, firstLoaded],
  );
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
  const status = useTasksReadStatus();
  const read = useWholeListRead() ? status : TASKS_READ.READING;
  const kept = useTasksListKept();
  useTabDrawnCount(PRODUCT_SURFACE.TASKS, !treeEmpty(tree));
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const managers = useWorkspaceManagers(useHomeStands() ? listing.workspace?.id : undefined);
  const home = useHomeGroups(tree, managers);
  const starts = useChiefStartsWork();

  const open = (id: string) => {
    if (managers.some((agent) => agent.id === id)) router.push(onOwnTab(iosAgentRoute(id)));
    else onSelect(id);
  };

  const found = listing.found;
  const workspaceId = listing.workspace?.id;

  const firstLoaded = useTasksFirstLoaded(
    workspaceId,
    read === TASKS_READ.READY || !treeEmpty(tree),
  );

  const newAbove = useTreeNewAbove(home, workspaceId, firstLoaded, hold);

  if (search.trim() !== "") {
    if (found.length === 0) {
      if (listing.searching)
        return <EmptyState title={READING_TASKS} symbol={GLYPH.SEARCH} loading />;

      return (
        (treeEmpty(tree) ? notRead(read, onRefresh) : undefined) ?? (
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

  const unread = treeEmpty(tree) ? notRead(read, onRefresh, kept) : undefined;

  if (unread !== undefined && APP_SIDEBAR) return unread;

  const none = treeEmpty(tree) && read === TASKS_READ.READY;

  const noneYet =
    none && starts.chief !== undefined ? (
      <EmptyState
        title={noneYetWords(TERM.TASK)}
        symbol={GLYPH.TASK}
        description={CHIEF_OF_STAFF_WORDS.ASK_TO_START}
      />
    ) : undefined;

  return (
    <RowList
      look={look}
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
          <AutomationsRowSection />
          {home.unread.length === 0 ? null : (
            <UnreadSection unread={home.unread} listing={listing} hold={hold} />
          )}
        </PartedSections>
      )}
      {none && !starts.on ? <ListSection footer={WORDS.NO_TASKS}>{null}</ListSection> : null}
    </RowList>
  );
}

function TreeSections({
  listing,
  hold,
  home,
  viewOptions,
}: {
  readonly listing: TasksListing;
  readonly hold: TreeHold;
  readonly home: HomeGroups<ListedAgent>;
  readonly viewOptions?: RowSubmenu | undefined;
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
      {APP_SIDEBAR ? null : <AutomationsRowSection />}
      {home.unread.length === 0 ? null : (
        <UnreadSection unread={home.unread} listing={listing} hold={hold} />
      )}
      {tree.pinned === undefined ? null : (
        <GroupSection group={tree.pinned} listing={listing} hold={hold} />
      )}
      {tree.following === undefined ? null : (
        <GroupSection group={tree.following} listing={listing} hold={hold} />
      )}
      <MyTasksSection
        listing={listing}
        hold={hold}
        count={underMyTasks}
        foldable={underMyTasksAny}
        viewOptions={viewOptions}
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
    case TASK_TREE_GROUP.REPOSITORY:
      return group.key === NO_REPOSITORY_KEY ? GLYPH.NO_REPOSITORY : GLYPH.REPOSITORY;
    case TASK_TREE_GROUP.ALL:
      return GLYPH.TASK;
  }
}

function headPicture(group: TaskTreeGroup): string | undefined {
  return group.kind === TASK_TREE_GROUP.REPOSITORY &&
    group.title !== undefined &&
    group.key !== NO_REPOSITORY_KEY
    ? group.key
    : undefined;
}

interface TaskMenuDoors extends TaskRowDoors {
  readonly askDelete: (task: TaskSummary) => void;
  readonly copyWords: (words: string) => void;
  readonly editDescription: (task: TaskSummary) => void;
  readonly newSubTask: (task: TaskSummary) => void;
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
            onPress: () => doors.newSubTask(task),
          },
          ...removeParentActs(task, overview.relations).map((action) => ({
            label: action.label,
            symbol: action.symbol,
            onPress: action.onPress,
          })),
          ...[
            relationSubmenu(task, doors.openRelation),
            ...placingSubmenus(task, overview.placing),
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
  task: TaskSummary | undefined,
  doors: {
    readonly newAgent: (task: TaskSummary) => void;
    readonly newSubTask: (task: TaskSummary) => void;
  },
): readonly BarAction[] {
  return [
    {
      label: WORDS.NEW_AGENT,
      symbol: GLYPH.AGENT,
      disabled: task === undefined,
      onPress: () => (task === undefined ? undefined : doors.newAgent(task)),
    },
    {
      label: WORDS.NEW_SUB_TASK,
      symbol: GLYPH.SUB_TASK,
      disabled: task === undefined,
      onPress: () => (task === undefined ? undefined : doors.newSubTask(task)),
    },
  ];
}

function useNewAgent(): (task: TaskSummary) => void {
  const router = useRouter();
  const handTask = useHandTask();

  return (task) => {
    handTask(task);
    router.push({ pathname: "/start-agent", params: { task: task.id } });
  };
}

function useEditDescriptionDoor(): (task: TaskSummary) => void {
  const router = useRouter();

  return (task) => router.push({ pathname: EDIT_DESCRIPTION_ROUTE, params: { task: task.id } });
}

function useHistoryDoor(): (task: TaskSummary) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return (task) => router.push({ pathname: onOwnTab(HISTORY_ROUTE), params: { id: task.id } });
}

export function useTaskRowDoors(): TaskRowDoors {
  const history = useHistoryDoor();
  const moveDoor = useMoveTaskDoor();

  return { history, moveDoor };
}

function useNewSubTask(): (task: TaskSummary) => void {
  const router = useRouter();
  const handTask = useHandTask();

  return (task) => {
    handTask(task);
    router.push({ pathname: "/start-task", params: { parent: task.id } });
  };
}

function agentState(status: AgentStatus): AgentRowState {
  if (agentAtWork(status)) return AGENT_ROW_STATE.WORKING;

  return status === AGENT_STATUS.FAILED ? AGENT_ROW_STATE.FAILED : AGENT_ROW_STATE.REST;
}

function standingMenus(
  overview: TaskOverview,
  members: readonly ListedMember[],
  photoOf: (userId: string) => MenuPhotoFile | undefined,
): StandingMenus {
  const { task } = overview;

  return {
    status: {
      label: WORDS.STATUS,
      choices: statusSubmenu(task, overview.setStatus).choices,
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
  readonly overview: TaskOverview;
  readonly onUnderBar?: ((under: boolean) => void) | undefined;
}) {
  const now = useMinute();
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
      createdBy={
        task.createdBy === undefined
          ? undefined
          : `${WORDS.CREATED_BY} ${task.createdBy.name}${LINE_PART}${provenanceText(task.createdAt, now)}`
      }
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
  readonly overview: TaskOverview;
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
      statusMenu={other === undefined ? undefined : statusSubmenu(other, overview.setStatus)}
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
        ...(sub && other !== undefined ? settleSwipes(other, overview.setStatus) : []),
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
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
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

function OverviewRelations({ overview }: { readonly overview: TaskOverview }) {
  const newSubTask = useNewSubTask();
  const openRelation = useOpenRelation();
  const { task, document, tasks } = overview;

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
      <ListSection
        title={WORDS.SUB_TASKS}
        foldable={subTasks.length > 0}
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
            { label: WORDS.NEW_SUB_TASK, symbol: GLYPH.ADD, onPress: () => newSubTask(task) },
            {
              label: RELATION_WORDS.LINK_SUB_TASK,
              symbol: GLYPH.LINK,
              onPress: () => openRelation(task, TASK_RELATION_KIND.SUB_TASK),
            },
          ],
        }}
      >
        {subTasks.map((sub) => (
          <RelatedTaskRow
            key={sub.id}
            overview={overview}
            id={sub.id}
            kind={TASK_RELATION_KIND.SUB_TASK}
            listing={listing}
          />
        ))}
      </ListSection>
      {related === 0 ? null : (
        <ListSection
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
        </ListSection>
      )}
    </>
  );
}

function agentSwipes(
  agent: TaskAgentLine["agent"],
  acts: ReturnType<typeof useAgentRowActs>,
  onArchive: ((agentId: string) => void) | undefined,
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
      onPress: () => onArchive(agent.id),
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
  askFace,
  asking,
  onCopyLink,
}: {
  readonly agent: TaskAgentLine["agent"];
  readonly name: string;
  readonly link: string | undefined;
  readonly acts: ReturnType<typeof useAgentRowActs>;
  readonly askFace: FaceAsk | undefined;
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

  const face = agent.face;

  const named: LongPressGroup = [
    rename,
    ...(face === undefined || archived || askFace === undefined
      ? []
      : [
          {
            label: CHANGE_FACE,
            symbol: GLYPH.CHANGE_FACE,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => askFace(agent.id, face),
          },
        ]),
  ];

  if (asking === undefined) return [links, named, archived ? [unarchiveAct(agent, acts)] : stop];

  return [
    links,
    named,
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
  const { question, ask: readAfresh, answered } = useArchiveAsk(asked?.agentId ?? "");
  const letGo = () => setAsked((was) => (was === undefined ? was : { ...was, presented: false }));
  const raised = useRef(0);

  return {
    archive: (agentId, asker) => {
      raised.current += 1;
      const mine = raised.current;
      letGo();
      void readAfresh(agentId).then((stands) => {
        if (stands && raised.current === mine) {
          setAsked({ agentId, asker, presented: true, deleting: undefined });
        }
      });
    },
    remove: ({ agentId, name, archived }, asker) => {
      raised.current += 1;
      setAsked({ agentId, asker, presented: true, deleting: deleteAgentWords(name, archived) });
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
        title: question.title,
        message: question.message,
        act: question.act,
        presented: asked.presented,
        onAct: () => {
          if (!asked.presented) return;
          const mine = raised.current;
          letGo();
          answered(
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
}

function useManagerPin(
  agent: ListedAgent,
  acts: ReturnType<typeof useAgentRowActs>,
): RowAction | undefined {
  const pinned = useAgentPinned(agent.id);

  if (agent.kind !== AGENT_KIND.MANAGER || agent.taskId !== null || agent.archivedAt !== undefined)
    return undefined;

  return {
    label: pinned ? WORDS.UNPIN : WORDS.PIN,
    symbol: pinned ? GLYPH.UNPIN : GLYPH.PIN,
    tone: ROW_ACTION_TONE.PIN,
    onPress: () => acts.pin(agent.id, !pinned, agent.taskId),
  };
}

function useAgentRowParts(agent: ListedAgent, name: string, asking: AgentAsking | undefined) {
  const agentActs = useAgentRowActs();
  const askFace = useFaceAsk();
  const asker = useRowAsker();
  const keeping = useKeeping();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const linkStep = linkWorkspaceStep(agent.workspaceId, workspaces);
  const pin = useManagerPin(agent, agentActs);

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
        asking === undefined ? undefined : (agentId) => asking.archive(agentId, asker),
      ),
      leadingActions: pin === undefined ? undefined : [pin],
      question: asking?.question(agent.id, asker),
      menu: [
        ...(pin === undefined ? [] : [[{ ...pin, tone: ROW_ACTION_TONE.NEUTRAL }]]),
        ...agentMenu({
          agent,
          name,
          link,
          acts: agentActs,
          askFace,
          asking:
            asking === undefined
              ? undefined
              : {
                  archive: () => asking.archive(agent.id, asker),
                  remove: () =>
                    asking.remove(
                      { agentId: agent.id, name, archived: agent.archivedAt !== undefined },
                      asker,
                    ),
                },
          onCopyLink: keeping.copyWords,
        }),
      ],
    },
  };
}

function useManagerPreviewFacts(agent: ListedAgent, name: string) {
  const listedAgents = useAgentWindow({ kind: AGENT_WINDOW.STARTED_BY_AGENT, agentId: agent.id });

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => listedAgents.map(({ id }) => id), [listedAgents]),
  );

  const waiting = useWaiting(agent.workspaceId).byAgent.get(agent.id) ?? 0;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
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

export const MANAGER_ROW_AMONG = {
  MANAGERS: "managers",
  OTHERS: "others",
} as const;

export type ManagerRowAmong = (typeof MANAGER_ROW_AMONG)[keyof typeof MANAGER_ROW_AMONG];

export function ManagerTaskRow({
  agent,
  asking,
  among = MANAGER_ROW_AMONG.OTHERS,
  needsYou,
  unread = managerChatUnread(agent),
}: {
  readonly agent: ListedAgent;
  readonly asking: AgentAsking;
  readonly among?: ManagerRowAmong | undefined;
  readonly needsYou?: number | undefined;
  readonly unread?: boolean | undefined;
}) {
  const name = agentName(agent);
  const state = agentGlyphState(agent.status);
  const { link, acts } = useAgentRowParts(agent, name, asking);
  const preview = useManagerPreviewFacts(agent, name);
  const { face } = agent;

  if (face === undefined)
    return <TaskAgentRow line={{ agent, waiting: 0, pullRequest: undefined }} asking={asking} />;

  return (
    <TaskRow
      id={agent.id}
      name={name}
      agent={{
        kind: KIND_BADGE.MANAGER,
        badged: among === MANAGER_ROW_AMONG.OTHERS,
        face,
        working: state === GLYPH_STATE.WORKING,
      }}
      unread={unread}
      needsYou={needsYou}
      agents={state === GLYPH_STATE.FAILED ? { kind: TASK_AGENTS_STATUS.FAILED } : undefined}
      at={agentLastMovedAt(agent)}
      link={link}
      {...acts}
      preview={managerPreview({ ...preview, face })}
    />
  );
}

function PendingManagerRow({ agent }: { readonly agent: ListedAgent }) {
  const name = agentName(agent);

  return (
    <TaskRow
      id={agent.id}
      name={name}
      agent={{ kind: KIND_BADGE.MANAGER, face: agent.face, working: true }}
      at={agent.createdAt}
    />
  );
}

export function DmTaskRow({
  row,
  asking,
}: {
  readonly row: DmRow<ListedAgent>;
  readonly asking: AgentAsking;
}) {
  if (isPendingManager(row.agent)) return <PendingManagerRow agent={row.agent} />;

  return row.agent.kind === AGENT_KIND.MANAGER && row.agent.face !== undefined ? (
    <ManagerTaskRow agent={row.agent} asking={asking} needsYou={row.needsYou} unread={row.unread} />
  ) : (
    <AgentDmRow row={row} asking={asking} />
  );
}

function AgentDmRow({
  row,
  asking,
}: {
  readonly row: DmRow<ListedAgent>;
  readonly asking: AgentAsking;
}) {
  const { agent, needsYou, unread } = row;
  const name = agentName(agent);
  const harness = providerOf(agent.model);
  const state = agentGlyphState(agent.status);
  const step = useHeldAgentStep(agent.id, agent.status);
  const { link, acts } = useAgentRowParts(agent, name, asking);

  return (
    <TaskRow
      id={agent.id}
      name={name}
      agent={{ kind: KIND_BADGE.AGENT, harness, working: state === GLYPH_STATE.WORKING }}
      unread={unread}
      needsYou={needsYou}
      agents={state === GLYPH_STATE.FAILED ? { kind: TASK_AGENTS_STATUS.FAILED } : undefined}
      at={agentLastMovedAt(agent)}
      link={link}
      {...acts}
      preview={agentPreview({
        name,
        harness,
        face: agent.face,
        status: agent.status,
        task: undefined,
        model: modelLabel(agent.model),
        runsOn: agentRunsOnWords(agent),
        step,
        waiting: needsYou,
        pullRequest: undefined,
      })}
    />
  );
}

export function TaskAgentRow({
  line,
  task,
  named = false,
  asking,
  nest,
}: {
  readonly line: TaskAgentLine;
  readonly nest?: AgentNest | undefined;
  readonly task?: TaskSummary | undefined;
  readonly named?: boolean | undefined;
  readonly asking?: AgentAsking | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const { agent, waiting, pullRequest } = line;
  const step = useHeldAgentStep(agent.id, agent.status);
  const name = agentName(agent);
  const harness = providerOf(agent.model);
  const runsOn = agentRunsOnWords(agent);
  const { acts } = useAgentRowParts(agent, name, asking);

  const platform = useDevicePlatform(agent.mac?.deviceId);

  return (
    <AgentRow
      id={agent.id}
      name={name}
      harness={harness}
      face={agent.face}
      state={agentState(agent.status)}
      runsOn={runsOn}
      runsOnGlyph={runsOnGlyph({ cloud: agent.machine !== AGENT_MACHINE.DEVICE, platform })}
      waiting={waiting}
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
              onPress: () => {
                const named = pullRequestAddressOf(pullRequest.url);

                if (named === undefined) {
                  openInSafari(pullRequest.url);

                  return;
                }

                const key = { workspaceId: agent.workspaceId, ...named };
                router.push(onOwnTab(iosRepositoryPullRequestRoute(key, agent.id)));
              },
            }
      }
      {...acts}
      preview={agentPreview({
        name,
        harness,
        face: agent.face,
        status: agent.status,
        task: task === undefined ? undefined : { name: task.name, status: task.status },
        model: modelLabel(agent.model),
        runsOn,
        step,
        waiting,
        pullRequest,
      })}
    />
  );
}

type AgentNest = {
  readonly depth: number;
  readonly fold: RowFold | undefined;
  readonly started: StartedAgentsStanding | undefined;
};

function OverviewAgents({
  overview,
  asking,
}: {
  readonly overview: TaskOverview;
  readonly asking: AgentAsking;
}) {
  const router = useRouter();
  const newAgent = useNewAgent();
  const inboxShown = useInboxShown();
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
    <ListSection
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
      <RowForEach data={tree} keyOf={({ entry }) => entry.agent.id}>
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
      </RowForEach>
      {overview.waitingElsewhere === 0 || !inboxShown ? null : (
        <LinkRow
          symbol={GLYPH.INBOX}
          label={threadsWaitingWords(overview.waitingElsewhere)}
          tone={LINK_ROW_TONE.ATTENTION}
          onPress={() => router.navigate("/inbox")}
        />
      )}
    </ListSection>
  );
}

let archivedUnfolded = false;

function OverviewArchived({
  overview,
  asking,
}: {
  readonly overview: TaskOverview;
  readonly asking: AgentAsking;
}) {
  const [folded, setFolded] = useState(!archivedUnfolded);

  if (overview.archived.length === 0) return null;

  return (
    <ListSection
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
      <RowForEach data={overview.archived} keyOf={(line) => line.agent.id}>
        {(line) => <TaskAgentRow line={line} task={overview.task} asking={asking} />}
      </RowForEach>
    </ListSection>
  );
}

function OverviewPages({ overview }: { readonly overview: TaskOverview }) {
  const now = useMinute();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const keeping = useKeeping();
  const { task, pages } = overview;
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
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
    <ListSection title={WORDS.PAGES} count={pages.length}>
      {pages.map((page) => (
        <LinkRow
          key={page.id}
          symbol={GLYPH.PAGE}
          label={page.title}
          detail={provenanceText(page.at, now)}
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
      ))}
    </ListSection>
  );
}

const DESCRIPTION_FIELD_ID = "description-words";

const COMMENT_WORDS = {
  COMMENT: "Comment",
  heard: (count: number) => countWords(count, TERM.COMMENT),
} as const;

function OverviewDescription({
  overview,
  body,
  onPressBlock,
}: {
  readonly overview: TaskOverview;
  readonly body: string;
  readonly onPressBlock?: ((at: number, x: number, y: number) => void) | undefined;
}) {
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
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  const linkStanding = useLinkStandings(
    useMemo(() => [shown], [shown]),
    task.repository,
    workspaces.find((each) => each.id === task.workspaceId),
    whole,
  );

  const chipPullRequests = useChipPullRequests(task.id);
  const openThread = (threadId: string) => openCommentThread(task.id, threadId);

  const withPictures = (section: ReactNode) => (
    <PicturesProvider
      owner={PICTURE_OWNER.TASK}
      ownerId={task.id}
      kind={PRODUCT_PICTURE_KIND.DESCRIPTION}
    >
      <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>
        {section}
      </ChipPullRequestsProvider>
    </PicturesProvider>
  );

  if (blocks.length === 0) {
    return withPictures(
      <ListSection title={WORDS.DESCRIPTION}>
        <WordsRow
          words={shown}
          repository={task.repository}
          onOpenLink={openLink}
          pictureSource={pictureSource}
          videoAt={videoAt}
          fileAt={fileAt}
          linkStanding={linkStanding}
          onPressAt={onPressBlock === undefined ? undefined : (x, y) => onPressBlock(0, x, y)}
        />
      </ListSection>,
    );
  }

  return withPictures(
    <ListSection title={WORDS.DESCRIPTION}>
      <RowForEach data={blocks} keyOf={(block) => `${block.from}`}>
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
              linkStanding={linkStanding}
              last={block.from === blocks.at(-1)?.from}
              marked={marked.get(block.from)}
              onOpenMarked={openThread}
              onPressAt={
                onPressBlock === undefined ? undefined : (x, y) => onPressBlock(block.from, x, y)
              }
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
      </RowForEach>
    </ListSection>,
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

function OverviewComments({
  overview,
  comments,
}: {
  readonly overview: TaskOverview;
  readonly comments: HeldRead<readonly DescriptionCommentThread[]>;
}) {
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
      <ListSection title={WORDS.COMMENTS}>
        <ReadFailedRow words={WORDS.COMMENTS_UNREAD} onRetry={retry} />
      </ListSection>
    );
  }

  if (open.length === 0 && resolved.length === 0) return null;

  return (
    <ListSection title={WORDS.COMMENTS} count={listed.length}>
      <RowForEach data={listed} keyOf={(thread) => thread.id}>
        {(thread) => (
          <CommentRow
            thread={thread}
            agents={agents}
            pictureOf={pictureOf}
            onSettle={comments.standing === HELD_STANDING.KEPT ? undefined : settle}
          />
        )}
      </RowForEach>
      {resolved.length === 0 ? null : (
        <LinkRow
          symbol={showingResolved ? GLYPH.COMMENT : GLYPH.RESOLVED}
          label={showingResolved ? COMMENTS_SHOWN.OPEN : COMMENTS_SHOWN.RESOLVED}
          detail={showingResolved ? undefined : `${resolved.length}`}
          onPress={() => setResolvedShown(!showingResolved)}
        />
      )}
    </ListSection>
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

function DescriptionReading() {
  return (
    <ListSection title={WORDS.DESCRIPTION}>
      <WordsRowSkeleton heard={WORDS.DESCRIPTION_READING} />
    </ListSection>
  );
}

function InlineDescriptionSection({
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
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  const linkStanding = useLinkStandings(
    useMemo(() => [body], [body]),
    task.repository,
    workspaces.find((each) => each.id === task.workspaceId),
    true,
  );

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
    <PicturesProvider
      owner={PICTURE_OWNER.TASK}
      ownerId={task.id}
      kind={PRODUCT_PICTURE_KIND.DESCRIPTION}
    >
      <ListSection title={WORDS.DESCRIPTION}>
        {inline.problem === undefined ? null : <ProblemLine text={inline.problem} />}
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
            linkStanding={linkStanding}
            keepClear={inline.mentions === undefined ? undefined : room}
            media={media}
            comments={comments}
            onComment={(commented) => openNewComment(task.id, commented)}
            testID={DESCRIPTION_FIELD_ID}
          />
        </FieldRow>
      </ListSection>
    </PicturesProvider>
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
    <ListSection title={WORDS.DESCRIPTION}>
      <WordsRow
        words=""
        placeholder={DESCRIPTION_EDIT_WORDS.PLACEHOLDER}
        repository={overview.task.repository}
        onOpenLink={openLink}
        onPressAt={() => onPress()}
      />
    </ListSection>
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
  opened = true,
}: {
  readonly opened?: boolean | undefined;
  readonly chrome?: InlineChrome | undefined;
  readonly onHeadUnderBar?: ((under: boolean) => void) | undefined;
  readonly overview: TaskOverview;
  readonly onRefresh: () => Promise<void>;
  readonly asking: AgentAsking;
  readonly drawn: DescriptionDrawn;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const openCommentThread = useOpenCommentThread();
  const { task, document } = overview;
  useScreenActivity((workspaces) => taskActivity(task, workspaces));
  useNoteOpened(
    opened
      ? { kind: SEARCH_FOUND_KIND.TASKS, id: task.id, workspaceId: task.workspaceId }
      : undefined,
  );
  const described = drawn === DESCRIPTION_DRAWN.WHOLE;

  const comments = useTaskCommentsRead(task.id);
  const threads = heldValue(comments) ?? NO_COMMENTS;
  const editDoor = useEditDescriptionDoor();

  const inPlace =
    chrome !== undefined && (document?.description.body.length ?? 0) <= INLINE_EDIT_MOST_CHARS;

  const inSheet = () => editDoor(task);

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
    <RowList look={LIST_LOOK.DETAIL} onSelect={open} onRefresh={onRefresh}>
      <ListSection>
        <OverviewHead overview={overview} onUnderBar={onHeadUnderBar} />
      </ListSection>
      <OverviewRelations overview={overview} />
      <OverviewAgents overview={overview} asking={asking} />
      <OverviewArchived overview={overview} asking={asking} />
      <OverviewPages overview={overview} />
      {drawn === DESCRIPTION_DRAWN.NONE ? null : !described ? (
        <DescriptionReading />
      ) : overview.documentRetry !== undefined ? (
        <ListSection title={WORDS.DESCRIPTION}>
          <ReadFailedRow words={WORDS.DESCRIPTION_UNREAD} onRetry={overview.documentRetry} />
        </ListSection>
      ) : document === undefined ? (
        <DescriptionReading />
      ) : chrome !== undefined && inPlace ? (
        <InlineDescriptionSection
          overview={overview}
          body={document.description.body}
          chrome={chrome}
        />
      ) : document.description.body.trim() === "" ? (
        <DescriptionPrompt overview={overview} onPress={inSheet} />
      ) : (
        <OverviewDescription
          overview={overview}
          body={document.description.body}
          onPressBlock={inSheet}
        />
      )}
      {described ? <OverviewComments overview={overview} comments={comments} /> : null}
    </RowList>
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
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const rail = useSideRail();
  const compose = useComposeAction();
  const tasksTitle = useTasksTitle();
  const { search, setSearch, listing, refreshTasks, viewMenu } = screen;
  const { field, placement } = useListSearchField(search, setSearch);

  return (
    <>
      <Stack.Screen options={{ title: tasksTitle }}>
        <Stack.SearchBar
          ref={field}
          placeholder={SEARCH_TASKS}
          placement={placement}
          {...TAB_ROOT_SEARCH}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      </Stack.Screen>
      <SettingsBarButton switcher={switcher} />
      <Stack.Toolbar placement="right">
        {railSwitcher}
        {stackBarMenu(viewMenu, rail)}
        {COMPOSE_FLOATS ? null : (
          <Stack.Toolbar.Button
            icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
            accessibilityLabel={compose.label}
            onPress={compose.onPress}
          >
            {compose.label}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
      <NewTaskFloats>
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
      </NewTaskFloats>
    </>
  );
}

type TaskDetailDoors = Pick<TasksListing, "setStatus" | "askDelete">;

type TaskDetail = {
  readonly detail: ReactNode;
  readonly detailBar: ColumnBar;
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

function useTaskDetail(
  selected: string | undefined,
  doors: TaskDetailDoors,
  chrome: InlineChrome,
  opened = true,
): TaskDetail {
  const newSubTask = useNewSubTask();
  const newAgent = useNewAgent();
  const openRelation = useOpenRelation();
  const moveDoor = useMoveTaskDoor();
  const held = useTaskOverview(selected);
  const { setStatus, askDelete } = doors;
  const overview = held === undefined ? undefined : { ...held, setStatus };
  const history = useHistoryDoor();
  const editDoor = useEditDescriptionDoor();
  const asking = useAgentRowAsk();
  const keeping = useKeeping();
  const { refreshTasks } = useInboxActs();
  const drawn = useDetailDescriptionDrawn(overview?.task.id);
  useTaskReadOnOpen(opened ? overview?.task : undefined);
  useSurfaceOpen(selected === undefined || !opened ? undefined : PRODUCT_SURFACE.TASK, selected);

  const detail =
    overview !== undefined ? (
      <InlineFoot chrome={chrome}>
        <OverviewPage
          key={overview.task.id}
          overview={overview}
          onRefresh={refreshTasks}
          asking={asking}
          drawn={drawn}
          chrome={chrome}
          opened={opened}
        />
      </InlineFoot>
    ) : selected === undefined ? (
      <NoSelection title={noSelectionWords(TERM.TASK)} />
    ) : (
      <TaskMissing taskId={selected} />
    );

  const acts = taskActs(overview?.task, { newAgent, newSubTask });

  const detailBar =
    overview === undefined
      ? { acts }
      : {
          acts,
          menu: menuWithout(
            taskMenu(overview, {
              askDelete,
              copyWords: keeping.copyWords,
              newSubTask,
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
      title: TASKS_TITLE.TASKS,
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
      {APP_SIDEBAR ? null : (
        <Stack.Screen options={{ headerShown: false, title: TASKS_TITLE.TASKS }} />
      )}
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

function mostRecentTask(tree: TaskTree): string | undefined {
  let recent: TaskSummary | undefined;

  for (const group of treeGroups(tree)) {
    for (const { task } of group.rows) {
      if (recent === undefined || task.updatedAt > recent.updatedAt) recent = task;
    }
  }

  return recent?.id;
}

function useOpenOnMostRecent(
  selected: string | undefined,
  recent: string | undefined,
  select: (id: string) => void,
): void {
  const latest = useRef(select);

  useEffect(() => {
    latest.current = select;
  });

  useFocusEffect(
    useCallback(() => {
      if (selected === undefined && recent !== undefined) latest.current(recent);
    }, [selected, recent]),
  );
}

type PickMadeIn = {
  readonly id: string | undefined;
  readonly workspaceId: string | undefined;
  readonly handings: number;
};

function treeHolds(tree: TaskTree, taskId: string): boolean {
  return treeGroups(tree).some((group) => group.rows.some(({ task }) => task.id === taskId));
}

function useSelectedInWorkspace(
  selected: string | undefined,
  workspaceId: string | undefined,
  tree: TaskTree,
) {
  const handings = useHandings(SPLIT_TAB.TASKS);

  const [madeIn, setMadeIn] = useState<PickMadeIn>({ id: selected, workspaceId, handings });

  useEffect(() => {
    const stale =
      madeIn.id !== selected ||
      madeIn.handings !== handings ||
      (madeIn.workspaceId === undefined && workspaceId !== undefined);

    if (stale) setMadeIn({ id: selected, workspaceId, handings });
  }, [selected, workspaceId, handings, madeIn]);

  const aside =
    selected !== undefined &&
    madeIn.id === selected &&
    madeIn.handings === handings &&
    madeIn.workspaceId !== undefined &&
    workspaceId !== undefined &&
    madeIn.workspaceId !== workspaceId &&
    !treeHolds(tree, selected);

  return aside ? undefined : selected;
}

function NoTasksPage({ starts }: { readonly starts: ChiefStartsWork }) {
  if (starts.chief !== undefined) {
    return (
      <EmptyState
        title={noneYetWords(TERM.TASK)}
        symbol={GLYPH.TASK}
        description={CHIEF_OF_STAFF_WORDS.ASK_TO_START}
      />
    );
  }

  if (starts.on) return <EmptyState title={READING_TASKS} symbol={GLYPH.TASK} loading />;

  return <EmptyState title={WORDS.NO_TASKS} symbol={GLYPH.TASK} />;
}

function TasksPage({
  selected,
  select,
  screen,
}: {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly screen: TasksScreenState;
}) {
  const chrome = useInlineChrome();
  const { tree, workspace } = screen.listing;
  const recent = mostRecentTask(tree);
  const current = useSelectedInWorkspace(selected, workspace?.id, tree);
  const landed = useLanded(SPLIT_TAB.TASKS);
  const opened = current !== undefined && current !== landed;
  const { detail, detailBar } = useTaskDetail(current ?? recent, screen.listing, chrome, opened);
  const pageBar = useDetailColumnBar(detailBar);
  const build = useSplitBuild();
  const status = useTasksReadStatus();
  const read = useWholeListRead() ? status : TASKS_READ.READING;
  const starts = useChiefStartsWork();

  useOpenOnMostRecent(selected, recent, (id) => {
    select(id);
    landOn(SPLIT_TAB.TASKS, id);
  });

  const empty =
    current === undefined && recent === undefined
      ? (notRead(read, screen.refreshTasks) ?? <NoTasksPage starts={starts} />)
      : undefined;

  return (
    <InlineSplitView
      build={build}
      sidebar={null}
      detail={empty ?? detail}
      detailBar={pageBar}
      chrome={chrome}
    />
  );
}

type SharedTasks = { readonly screen: TasksScreenState; readonly hold: TreeHold };

const SharedTasksContext = createContext<SharedTasks | undefined>(undefined);

export function SidebarTasksProvider({ children }: { readonly children: ReactNode }) {
  const [search, setSearch] = useState("");
  const screen = useTasksScreen({ search, setSearch });
  const hold = useTreeHold();
  const home = useHomeGroups(screen.listing.tree, NO_MANAGERS);
  const shared = useMemo(() => ({ screen, hold }), [screen, hold]);
  const workspaceId = screen.listing.workspace?.id;
  const read = useTasksReadStatus();

  const firstLoaded = useTasksFirstLoaded(
    workspaceId,
    read === TASKS_READ.READY || !treeEmpty(screen.listing.tree),
  );

  const newAbove = useTreeNewAbove(home, workspaceId, firstLoaded, hold);

  const tasks = {
    newAbove,
    sections: (
      <TreeSections
        listing={screen.listing}
        hold={hold}
        home={home}
        viewOptions={rowSubmenuOf(screen.viewMenu)}
      />
    ),
  };

  return (
    <SharedTasksContext value={shared}>
      <SectionIconAsking>
        <SidebarTasksContext value={tasks}>{children}</SidebarTasksContext>
        <StatusQuestionAsk question={screen.status} />
        <StatusQuestionAsk question={screen.deletion} />
      </SectionIconAsking>
    </SharedTasksContext>
  );
}

function TasksSharedRoot() {
  const shared = useContext(SharedTasksContext);
  const sizeClass = useWindowSizeClass();
  const { selected, select } = useSplitSelection(SPLIT_TAB.TASKS);

  if (shared === undefined) throw new Error("An iPad's Tasks stands under SidebarTasksProvider.");

  const { screen, hold } = shared;

  return sizeClass === WINDOW_SIZE_CLASS.REGULAR ? (
    <TasksPage selected={selected} select={select} screen={screen} />
  ) : (
    <TasksStackList screen={screen} hold={hold} />
  );
}

export function TasksListScreen() {
  return APP_SIDEBAR ? <TasksSharedRoot /> : <TasksOwnRoot />;
}

function TasksOwnRoot() {
  const sizeClass = useWindowSizeClass();
  const { selected, select } = useSplitSelection(SPLIT_TAB.TASKS);
  const [search, setSearch] = useState("");
  const screen = useTasksScreen({ search, setSearch });
  const hold = useTreeHold();

  return (
    <FaceAsking>
      <SectionIconAsking>
        {sizeClass === WINDOW_SIZE_CLASS.REGULAR ? (
          <TasksSplitScreen selected={selected} select={select} screen={screen} hold={hold} />
        ) : (
          <TasksStackList screen={screen} hold={hold} />
        )}
        <StatusQuestionAsk question={screen.status} />
        <StatusQuestionAsk question={screen.deletion} />
      </SectionIconAsking>
    </FaceAsking>
  );
}

function numberedIn(id: string, workspace: string | undefined): boolean {
  return (
    workspace !== undefined &&
    taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: id }) !== undefined
  );
}

export function TaskScreen() {
  const { id, workspace } = useLocalSearchParams<{ id: string; workspace?: string }>();
  const router = useRouter();
  const tasksTitle = useTasksTitle();
  const colors = useColors();
  const rail = useSideRail();
  const found = useFoundTask(id, workspace);
  const pushStarted = usePushStarted();
  const held = useTaskOverview(found.taskId, pushStarted);

  const statusDoors = useMemo(
    () => (held === undefined ? NO_STATUS_DOORS : timedStatusDoors(held)),
    [held],
  );

  const { setStatus, question } = useStatusAsk(statusDoors);

  const overview = held === undefined ? undefined : { ...held, setStatus };
  const { remove } = useTaskWrites();
  const deletion = useDeleteAsk(remove, () => router.back());
  const newSubTask = useNewSubTask();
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
          newSubTask,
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
  useTaskReadOnOpen(handed || !stood ? undefined : overview?.task);

  return (
    <>
      <Stack.Screen
        options={{
          headerBackTitle: tasksTitle,
          title:
            overview === undefined
              ? ""
              : headUnder
                ? overview.task.name
                : taskPath(overview.task, overview.workspace).join(PATH_PART),
          headerTitleStyle: headUnder
            ? { ...BAR_TITLE.SCREEN, color: colors.TEXT }
            : { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
        }}
      />
      <InlineBar chrome={chrome}>
        {menu === undefined || overview === undefined ? null : (
          <Stack.Toolbar placement="right">
            {stackBarMenu(menu, rail)}
            <Stack.Toolbar.Button
              icon={glyphSymbol(GLYPH.AGENT)}
              accessibilityLabel={WORDS.NEW_AGENT}
              onPress={() => newAgent(overview.task)}
            >
              {WORDS.NEW_AGENT}
            </Stack.Toolbar.Button>
          </Stack.Toolbar>
        )}
      </InlineBar>
      <InlineDock chrome={chrome}>
        <Screen>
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
            <TaskMissing taskId={id} workspace={workspace} />
          )}
        </Screen>
      </InlineDock>
      <StatusQuestionAsk question={question} />
      <StatusQuestionAsk question={deletion.question} />
    </>
  );
}
