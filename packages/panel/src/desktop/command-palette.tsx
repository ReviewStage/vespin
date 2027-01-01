import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import {
  PRODUCT_PALETTE_FILTER,
  PRODUCT_PALETTE_KIND,
  PRODUCT_SURFACE_EVENT,
  type ProductPaletteFilter,
  type ProductPaletteKind,
} from "@repo/features/analytics";
import { automationTriggerText } from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { fileName } from "@repo/features/code-ref-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { holderName, type InboxAnyHolder, type InboxListed } from "@repo/features/inbox-list-model";
import {
  MESSAGE_HIT_WORDS,
  type MessageHitOpening,
  messageHitMarks,
  messageHitWhere,
  messageHitWho,
  type OpenedMessageHit,
  openedMessageHits,
} from "@repo/features/message-search-model";
import { formatCount } from "@repo/features/number-format";
import type { PlainLinkNames } from "@repo/features/place-chip-model";
import { storedTitle } from "@repo/features/plain-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SEARCH_FOUND_KIND, SHOW_ALL } from "@repo/features/search-found-model";
import { GO_TO, GO_TO_TITLE, GO_TO_WORDS, type GoTo } from "@repo/features/search-go-to-model";
import { RECENT_WORDS, recentRows } from "@repo/features/search-recent-model";
import {
  hitRangesIn,
  SEARCH_TIER,
  type SearchHit,
  type SearchSubject,
  searchHit,
} from "@repo/features/search-score";
import {
  type MatchRange,
  matchesTokens,
  matchRanges,
  searchTokens,
} from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import { orderTasks, repositoryLabel } from "@repo/features/task-list-model";
import {
  TASK_RELATION_KIND,
  TASK_TREE_BOUNDS,
  TASK_TREE_ENTRY,
  type TaskPullRequestLine,
  type TaskSummary,
  type TaskTreeAnswer,
} from "@repo/features/task-wire";
import {
  SETTLED_STATUS,
  settleOffered,
  sidebarTasks,
  TASK_REGION,
} from "@repo/features/tasks-model";
import { loadingWords, noMatchWords, readFailedWords, TERM, VERB } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { taskManagerChoicesOf } from "@repo/features/workspace-managers-model";
import type {
  Workspace,
  WorkspaceMember,
  WorkspaceMembersAnswer,
} from "@repo/features/workspace-wire";
import type { AppInboxTask } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead, heldValue, standingHolds } from "@repo/host/held-read";
import {
  type LiveReadHeld,
  repositoryPathsQuery,
  useTransportLiveRead,
  workspaceMembersQuery,
} from "@repo/host/react";
import { HOST_CAPABILITY, type HostCapability } from "@repo/settings";
import type { SettingsSearchEntry } from "@repo/settings/settings-sections";
import {
  SETTINGS_PAGE_LIST,
  type SettingsSubPage,
  type SettingsView,
  settingsPageFormerTitles,
} from "@repo/settings/settings-views";
import {
  APP_COMMAND,
  APP_SHORTCUT_GROUPS,
  APP_SHORTCUTS,
  type AppCommand,
  appCommandLabel,
  commandForKey,
  commandKeys,
  isKeyedCommand,
  type KeyedCommand,
  PALETTE_COMMANDS,
  SHORTCUT_KEY,
  type ShortcutChord,
  shortcutKeys,
  shortcutLabel,
} from "@repo/settings/shortcuts";
import {
  CHOICE_BAR_FOCUS,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  ErrorState,
  GearIcon,
  NOTE_LINE_LOOK,
  NoteLine,
  Shortcut,
  useMinute,
} from "@repo/ui";
import {
  COMMAND_PRESENTATION,
  CommandDialog,
  type CommandDialogProps,
  type CommandGroup,
  type CommandItem,
} from "@repo/ui/command";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate, ReplayWords } from "@repo/ui/session-replay-marks";
import { changesTab, fileTab, inTaskOrder, STRIP_TAB_KIND, tabKey } from "@repo/ui/tab-strip-model";
import { APP_PANEL_TAB, type AppPanelTab } from "@repo/wire/app-settings";
import { Predicate } from "effect";
import {
  Fragment,
  isValidElement,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ACTOR_KIND,
  type Actor,
  actorName,
  assigneeFace,
  type EditReader,
} from "../actor-model.js";
import {
  ACTOR_SIZE,
  ActorMark,
  AssigneeFaceMark,
  AutomationCard,
  automationActor,
} from "../actor-ref.js";
import {
  appCommandOffered,
  runAppCommand,
  useAppCommand,
  useOverlayHold,
} from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { type SettingsDoors, useSettingsPanel } from "../app-settings.js";
import {
  COMMAND_PLACE,
  commandWords,
  PANEL_COMMAND,
  type PanelCommand,
  panelCommandOf,
} from "../command-items.js";
import { selectDemoRun } from "../demo-run.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { MessageHitAuthorIcon, MessageHitTitle } from "../entities/message-hit-icon.js";
import { unreadShown } from "../failure-report.js";
import { useEarlyAccessFeatures } from "../feature-flags.js";
import { type InboxView, useInboxView } from "../inbox-route.js";
import { type CopyLink, inSidePanel } from "../links-at-hand.js";
import type { LinkAtHand } from "../links-at-hand-model.js";
import { MemberDirectory, useWorkspaceDirectory } from "../member-directory.js";
import { memberRows } from "../member-rows.js";
import { PANEL_SPAN, useKeystrokeSpans } from "../panel-spans.js";
import { useAutomationsDoor, useInboxDoor, useSearchDoor } from "../places/routed-doors.js";
import { useFollowedLinks } from "../places/window-followers.js";
import { Highlighted } from "../search-field.js";
import { settingsPageOf } from "../settings/pages.js";
import { settingsPageShown, settingsRowsInput } from "../settings/settings-rows.js";
import {
  landOnSettingsRow,
  resultPageWord,
  type SettingsSearchInput,
  settingsSearchEntries,
} from "../settings-search.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { FIRST_DRAW } from "../surface-open-span.js";
import {
  NAMED_ORDER,
  type TaskListRows,
  useNamedTask,
  useNamedTasksAtRest,
  useTaskListCollections,
  useTaskListRows,
} from "../task-list-collections.js";
import { agentSummaryEnd } from "../tasks/agent-menu-row.js";
import { agentName } from "../tasks/agent-model.js";
import { AgentCard, agentSubject, NOTHING_HELD } from "../tasks/agent-ref.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { useChangesPeopleOf } from "../tasks/changes-people.js";
import { fileLook } from "../tasks/file-look.js";
import { FileCard } from "../tasks/file-ref.js";
import { refusalLine } from "../tasks/file-tab-model.js";
import { InboxItemCard, InboxItemEnd, inboxItemGlyph } from "../tasks/inbox-item-parts.js";
import { useOpenMessageHit } from "../tasks/message-hit-open.js";
import { MESSAGE_SEARCH_VIEW_WORDS } from "../tasks/message-search-view-model.js";
import { type RunOffer, runPaletteRows, useRunActions } from "../tasks/run-actions-button.js";
import { DRAWN_KINDS, SIDE_PANEL_TAB_KIND } from "../tasks/side-panel-tab-kinds.js";
import { ManagerGlyph, openPlanStanding, TAB_KIND, tabLook } from "../tasks/tab-look.js";
import { markReadItem, type OpenTaskRename, useTaskRenameOffer } from "../tasks/task-menu-items.js";
import { ManagerMark, TaskKey } from "../tasks/task-standing.js";
import { isOverviewTab } from "../tasks/task-tab-model.js";
import {
  type AgentsControl,
  type HeldPeople,
  placeAgents,
  useTaskAgents,
} from "../tasks/use-agents.js";
import { anyChoiceOf } from "../tasks/use-inbox-listing.js";
import { type InboxSearch, useInboxSearch } from "../tasks/use-inbox-search.js";
import { useInboxWaitingTasks } from "../tasks/use-inbox-slices.js";
import { usePlainLinkNames } from "../tasks/use-link-standing.js";
import { type MessageSearchRead, useMessageSearch } from "../tasks/use-message-search.js";
import { useServiceTaskSearch } from "../tasks/use-service-task-search.js";
import type { SidePanelControl } from "../tasks/use-side-panel.js";
import { type StandingWrites, useStandingWrites } from "../tasks/use-standing-writes.js";
import { type ReadMarks, useReadMarks } from "../tasks/use-task-looks.js";
import { useTaskOrigin } from "../tasks/use-task-origin.js";
import {
  type TaskRelationWrites,
  useTaskRelationWrites,
} from "../tasks/use-task-relation-writes.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useOpenLocalTab, useShowShellTab } from "../tasks/use-terminal-session.js";
import { useUnarchivedAgents } from "../tasks/use-workspace-agents.js";
import { useWindowAccount } from "../tasks/window-account.js";
import { useManagerChoices } from "../tasks/workspace-managers.js";
import { Time } from "../time.js";
import { selectCapability, useAppStateSlice } from "../use-app-state.js";
import { useDrawnThroughExit } from "../use-held-through-exit.js";
import { useSurfaceOpenSpan } from "../use-surface-open-span.js";
import { actingCommand } from "./action-menu.js";
import { agentEntries } from "./agent-entries.js";
import { inboxEntries } from "./main-tabs.js";
import { PhoneBack, PhoneHead } from "./phone-head.js";
import { type SearchRecent, useSearchRecent } from "./search-recent.js";
import { ADD_SECTION, changesOffers, panelOffers } from "./side-panel.js";
import type { AddEntry } from "./strip-tabs.js";
import { taskOf } from "./task-actions.js";
import { homeTaskCardOf, TaskRowStatus } from "./task-card.js";
import { type StandingDoor, useStandingDoor } from "./task-row-parts.js";
import { useAutomations } from "./use-automations.js";
import { WorkspaceRef } from "./workspace-ref.js";

const PALETTE_FILTER = {
  ALL: "all",
  AGENTS: "agents",
  INBOX: "inbox",
  MESSAGES: "messages",
  COMMANDS: "commands",
  SETTINGS: "settings",
  AUTOMATIONS: "automations",
  TASKS: "plans",
  THIS_TASK: "this-task",
  PEOPLE: "people",
  FILES: "files",
} as const;

type PaletteFilter = (typeof PALETTE_FILTER)[keyof typeof PALETTE_FILTER];

type PaletteKind = Exclude<PaletteFilter, typeof PALETTE_FILTER.ALL>;

const PALETTE_FILTERS: readonly PaletteFilter[] = Object.values(PALETTE_FILTER);

const TASKLESS_FILTERS: readonly PaletteFilter[] = PALETTE_FILTERS.filter(
  (each) => each !== PALETTE_FILTER.THIS_TASK,
);

const FILTER_LABEL = {
  [PALETTE_FILTER.ALL]: "All",
  [PALETTE_FILTER.AGENTS]: "Agents",
  [PALETTE_FILTER.INBOX]: "Inbox",
  [PALETTE_FILTER.MESSAGES]: MESSAGE_HIT_WORDS.MESSAGES,
  [PALETTE_FILTER.COMMANDS]: "Commands",
  [PALETTE_FILTER.SETTINGS]: "Settings",
  [PALETTE_FILTER.AUTOMATIONS]: "Automations",
  [PALETTE_FILTER.TASKS]: "Tasks",
  [PALETTE_FILTER.THIS_TASK]: "This task",
  [PALETTE_FILTER.PEOPLE]: "People",
  [PALETTE_FILTER.FILES]: "Files",
} as const satisfies Record<PaletteFilter, string>;

function filterPlaceholder(filter: PaletteFilter): string {
  return filter === PALETTE_FILTER.ALL
    ? `Search ${PRODUCT_NAME}`
    : `Search ${FILTER_LABEL[filter].toLowerCase()}`;
}

const KIND_ROWS = {
  ALL: 5,
  FILTERED: 50,
  ALL_MESSAGES: 3,
} as const;

const SEARCH_TITLE = "Search";

const GO_TO_COMMAND = {
  [GO_TO.AUTOMATIONS]: APP_COMMAND.AUTOMATIONS,
  [GO_TO.SETTINGS]: APP_COMMAND.SETTINGS,
} as const satisfies Record<GoTo, AppCommand>;

const GO_TO_GLYPH = {
  [GO_TO.AUTOMATIONS]: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  [GO_TO.SETTINGS]: <EntityGlyph kind={ENTITY_KIND.SETTINGS} />,
} as const satisfies Record<GoTo, React.JSX.Element>;

const PAGE_GROUP = {
  RECENT: "recent",
  MANAGERS: "managers",
  GO_TO: "go-to",
} as const;

type PaletteSectionId = PaletteKind | (typeof PAGE_GROUP)[keyof typeof PAGE_GROUP];

const PALETTE_FILTER_EVENT = {
  [PALETTE_FILTER.ALL]: PRODUCT_PALETTE_FILTER.ALL,
  [PALETTE_FILTER.AGENTS]: PRODUCT_PALETTE_FILTER.AGENTS,
  [PALETTE_FILTER.INBOX]: PRODUCT_PALETTE_FILTER.INBOX,
  [PALETTE_FILTER.MESSAGES]: PRODUCT_PALETTE_FILTER.MESSAGES,
  [PALETTE_FILTER.COMMANDS]: PRODUCT_PALETTE_FILTER.COMMANDS,
  [PALETTE_FILTER.SETTINGS]: PRODUCT_PALETTE_FILTER.SETTINGS,
  [PALETTE_FILTER.AUTOMATIONS]: PRODUCT_PALETTE_FILTER.AUTOMATIONS,
  [PALETTE_FILTER.TASKS]: PRODUCT_PALETTE_FILTER.TASKS,
  [PALETTE_FILTER.THIS_TASK]: PRODUCT_PALETTE_FILTER.THIS_TASK,
  [PALETTE_FILTER.PEOPLE]: PRODUCT_PALETTE_FILTER.PEOPLE,
  [PALETTE_FILTER.FILES]: PRODUCT_PALETTE_FILTER.FILES,
} as const satisfies Record<PaletteFilter, ProductPaletteFilter>;

const PALETTE_SECTION_EVENT = {
  [PALETTE_FILTER.AGENTS]: PRODUCT_PALETTE_KIND.AGENTS,
  [PALETTE_FILTER.INBOX]: PRODUCT_PALETTE_KIND.INBOX,
  [PALETTE_FILTER.MESSAGES]: PRODUCT_PALETTE_KIND.MESSAGES,
  [PALETTE_FILTER.COMMANDS]: PRODUCT_PALETTE_KIND.COMMANDS,
  [PALETTE_FILTER.SETTINGS]: PRODUCT_PALETTE_KIND.SETTINGS,
  [PALETTE_FILTER.AUTOMATIONS]: PRODUCT_PALETTE_KIND.AUTOMATIONS,
  [PALETTE_FILTER.TASKS]: PRODUCT_PALETTE_KIND.TASKS,
  [PALETTE_FILTER.THIS_TASK]: PRODUCT_PALETTE_KIND.THIS_TASK,
  [PALETTE_FILTER.PEOPLE]: PRODUCT_PALETTE_KIND.PEOPLE,
  [PALETTE_FILTER.FILES]: PRODUCT_PALETTE_KIND.FILES,
  [PAGE_GROUP.RECENT]: PRODUCT_PALETTE_KIND.RECENT,
  [PAGE_GROUP.MANAGERS]: PRODUCT_PALETTE_KIND.MANAGERS,
  [PAGE_GROUP.GO_TO]: PRODUCT_PALETTE_KIND.GO_TO,
} as const satisfies Record<PaletteSectionId, ProductPaletteKind>;

const MANAGER_WORD = "Manager";

const FIRST_ROW = "1";

const noFocusMove = (): void => undefined;

const NOTHING_MATCHES = noMatchWords(TERM.RESULT);

const FILES_READ = {
  READING: "reading",
  LISTED: "listed",
  MISSED: "missed",
  FAILED: "failed",
} as const;

type FilesRead =
  | { read: typeof FILES_READ.READING }
  | { read: typeof FILES_READ.LISTED; paths: readonly string[]; truncated: boolean }
  | { read: typeof FILES_READ.MISSED; notice: string }
  | { read: typeof FILES_READ.FAILED };

const NO_REPOSITORY_LINE = "Open a task with a repository to search its files.";

const FILES_MISSED_LINE = "Couldn't load the files.";

const READING_LINE = loadingWords(`the repository's ${TERM.FILE.many}`);

const TASKS_READING_LINE = loadingWords(`your ${TERM.TASK.many}`);
const TASKS_FAILED_LINE = readFailedWords(`your ${TERM.TASK.many}`);

const INBOX_READING_LINE = loadingWords("your inbox");
const INBOX_FAILED_LINE = "Couldn't load your inbox.";

const SNIPPET_REACH = 40;

const PEOPLE_READING_LINE = loadingWords(`the workspace's ${TERM.MEMBER.many}`);
const PEOPLE_FAILED_LINE = "Couldn't load the workspace's members.";

const AUTOMATIONS_FAILED_LINE = "Couldn't load your automations.";

const PALETTE_NOTICE = {
  SAID: "said",
  READING: "reading",
  FAILED: "failed",
} as const;

type PaletteNotice =
  | {
      readonly kind: typeof PALETTE_NOTICE.SAID | typeof PALETTE_NOTICE.READING;
      readonly line: ReactNode;
    }
  | {
      readonly kind: typeof PALETTE_NOTICE.FAILED;
      readonly line: string;
      readonly onRetry: () => void;
    };

const TRUNCATED_LINE = `Only the repository's first ${formatCount(TASK_TREE_BOUNDS.MAX_RECURSIVE_ENTRIES)} entries are searched.`;

interface FooterHint {
  chords: readonly ShortcutChord[];
  label: string;
}

const RETURN_WORD = {
  RUN: "Run",
  OPEN: VERB.OPEN,
} as const;

function listHints(returnWord: (typeof RETURN_WORD)[keyof typeof RETURN_WORD]): FooterHint[] {
  return [
    {
      chords: [
        { key: SHORTCUT_KEY.UP, bare: true },
        { key: SHORTCUT_KEY.DOWN, bare: true },
      ],
      label: "Select",
    },
    { chords: [{ key: SHORTCUT_KEY.ENTER, bare: true }], label: returnWord },
  ];
}

const FILTER_HINT = {
  EMPTY: {
    chords: [
      { key: SHORTCUT_KEY.LEFT, bare: true },
      { key: SHORTCUT_KEY.RIGHT, bare: true },
    ],
    label: "Filter",
  },
  TYPED: {
    chords: [APP_SHORTCUTS[APP_COMMAND.BACK].chord, APP_SHORTCUTS[APP_COMMAND.FORWARD].chord],
    label: "Filter",
  },
} as const satisfies Record<string, FooterHint>;

const SETTINGS_WORD = "Settings";

const ARCHIVED_WORD = "Archived";

function escapeOnly(command: KeyedCommand): boolean {
  return APP_SHORTCUTS[command].chord.key === SHORTCUT_KEY.ESCAPE;
}

const ONE_STEP: ReadonlySet<AppCommand> = new Set([
  APP_COMMAND.FIND_NEXT,
  APP_COMMAND.FIND_PREVIOUS,
  APP_COMMAND.PREVIOUS_INBOX_ITEM,
  APP_COMMAND.NEXT_INBOX_ITEM,
  APP_COMMAND.MOVE_TAB_LEFT,
  APP_COMMAND.MOVE_TAB_RIGHT,
  APP_COMMAND.MOVE_ROW_UP,
  APP_COMMAND.MOVE_ROW_DOWN,
  APP_COMMAND.NEXT_RECENT_TAB,
  APP_COMMAND.PREVIOUS_RECENT_TAB,
  APP_COMMAND.PREVIOUS_TASK,
  APP_COMMAND.NEXT_TASK,
]);

const LISTED_AS_AGENT: ReadonlySet<AppCommand> = new Set([APP_COMMAND.HOME]);

const LISTED_COMMANDS: readonly AppCommand[] = [
  ...APP_SHORTCUT_GROUPS.flatMap((group) => group.commands).filter(
    (command) => !escapeOnly(command) && !ONE_STEP.has(command) && !LISTED_AS_AGENT.has(command),
  ),
  APP_COMMAND.MARK_TASK_DONE,
  APP_COMMAND.SEND_FEEDBACK,
  ...PALETTE_COMMANDS,
];

const COPY_LINK_TERMS = ["link", "share", "url"] as const;

interface PaletteRow {
  icon?: React.ReactNode;
  label: string;
  detail?: string | undefined;
  detailShown?: boolean | undefined;
  workspace?: Workspace | undefined;
  endMark?: React.JSX.Element | undefined;
  people?: readonly string[] | undefined;
  card?: React.ReactNode;
  command?: KeyedCommand | undefined;
  terms: readonly string[];
  taskKey?: { readonly workspaceName: string; readonly number: number } | undefined;
  keywords?: readonly string[] | undefined;
  loose?: boolean | undefined;
  onChoose: () => void;
  replayMasked?: boolean | undefined;
  snippet?:
    | {
        readonly title: React.ReactNode;
        readonly text: string;
        readonly ranges: readonly MatchRange[];
      }
    | undefined;
}

type RowWords = Pick<PaletteRow, "label" | "terms" | "taskKey" | "keywords" | "loose">;

interface UndrawnRow {
  readonly id: string;
  readonly subject: SearchSubject;
  readonly draw: () => PaletteRow;
}

interface DrawnSection {
  readonly id: string;
  readonly counted: PaletteSectionId;
  readonly label?: string | undefined;
  readonly rows: readonly PaletteRow[];
  readonly note?: ReactNode;
  readonly act?: CommandGroup["act"];
}

interface PaletteSection {
  kind: PaletteKind;
  rows: readonly PaletteRow[];
  notice: PaletteNotice | undefined;
}

function rowSubject(row: RowWords): SearchSubject {
  return {
    label: row.label,
    lines: row.terms.filter((term) => term !== row.label),
    key:
      row.taskKey === undefined
        ? undefined
        : taskKey(row.taskKey.workspaceName, row.taskKey.number),
    keywords: row.keywords,
    loose: row.loose,
  };
}

function subjectScore(subject: SearchSubject, query: string): number {
  return searchHit(subject, query)?.score ?? 0;
}

function rowScore(row: PaletteRow, query: string): number {
  return subjectScore(rowSubject(row), query);
}

function undrawnRow(
  id: string,
  words: RowWords,
  draw: () => Omit<PaletteRow, keyof RowWords>,
): UndrawnRow {
  return { id, subject: rowSubject(words), draw: () => ({ ...draw(), ...words }) };
}

function pathScore(path: string, query: string): number {
  const lowered = path.toLowerCase();

  for (const letter of query.toLowerCase()) {
    if (letter.trim() !== "" && !lowered.includes(letter)) return 0;
  }

  return searchHit({ label: fileName(path), lines: [path], loose: true }, query)?.score ?? 0;
}

function ranked<Item>(
  items: readonly Item[],
  query: string,
  limit: number,
  score: (item: Item) => number,
): readonly Item[] {
  if (searchTokens(query).length === 0) return items.slice(0, limit);

  return items
    .flatMap((item) => {
      const scored = score(item);

      return scored > 0 ? [{ item, score: scored }] : [];
    })
    .sort((first, second) => second.score - first.score)
    .slice(0, limit)
    .map((each) => each.item);
}

function filesAtHand(panel: Pick<SidePanelControl, "files" | "order">): readonly string[] {
  const placed = inTaskOrder(panel.files, panel.order, (file) => fileTab(file.path));

  return [...new Set(placed.map((file) => file.path))];
}

function leadingPaths(
  paths: readonly string[],
  listed: ReadonlySet<string>,
  leading: readonly string[],
  limit: number,
): readonly string[] {
  const lead = leading.filter((path) => listed.has(path)).slice(0, limit);
  const led = new Set(lead);
  const rest: string[] = [];

  for (const path of paths) {
    if (lead.length + rest.length >= limit) break;

    if (!led.has(path)) rest.push(path);
  }

  return [...lead, ...rest];
}

function filesOf(answer: TaskTreeAnswer): FilesRead {
  if ("folder" in answer) {
    return {
      read: FILES_READ.LISTED,
      paths: answer.folder.entries
        .filter((entry) => entry.kind === TASK_TREE_ENTRY.FILE)
        .map((entry) => entry.name),
      truncated: answer.folder.truncated,
    };
  }

  return { read: FILES_READ.MISSED, notice: refusalLine(answer.refusal, answer.branch) };
}

function filesHeld(files: HeldRead<TaskTreeAnswer>): FilesRead {
  if (files.standing === HELD_STANDING.NEVER) return { read: FILES_READ.READING };

  if (files.standing === HELD_STANDING.NEVER_FAILED) return { read: FILES_READ.FAILED };

  return filesOf(files.value);
}

function filesNotice(
  repositoryOpen: boolean,
  held: FilesRead | undefined,
  onRetry: () => void,
): PaletteNotice | undefined {
  if (!repositoryOpen) return { kind: PALETTE_NOTICE.SAID, line: NO_REPOSITORY_LINE };

  if (held === undefined || held.read === FILES_READ.READING) {
    return { kind: PALETTE_NOTICE.READING, line: READING_LINE };
  }

  if (held.read === FILES_READ.FAILED) {
    return { kind: PALETTE_NOTICE.FAILED, line: FILES_MISSED_LINE, onRetry };
  }

  return held.read === FILES_READ.MISSED
    ? { kind: PALETTE_NOTICE.SAID, line: <ReplayPrivate>{held.notice}</ReplayPrivate> }
    : undefined;
}

function tasksNotice(
  tasks: Pick<TasksControl, "signedIn" | "listRead" | "listFailed" | "onRetryList">,
): PaletteNotice | undefined {
  if (!tasks.signedIn || tasks.listRead) return undefined;

  return tasks.listFailed
    ? { kind: PALETTE_NOTICE.FAILED, line: TASKS_FAILED_LINE, onRetry: tasks.onRetryList }
    : { kind: PALETTE_NOTICE.READING, line: TASKS_READING_LINE };
}

function peopleNotice(
  tasks: Pick<TasksControl, "signedIn" | "workspace" | "workspaces" | "listFailed">,
  { held, retry }: LiveReadHeld<WorkspaceMembersAnswer>,
): PaletteNotice | undefined {
  if (tasks.workspace === undefined) {
    const coming = tasks.signedIn && tasks.workspaces.length === 0 && !tasks.listFailed;

    return coming ? { kind: PALETTE_NOTICE.READING, line: PEOPLE_READING_LINE } : undefined;
  }

  if (standingHolds(held.standing)) return undefined;

  return held.standing === HELD_STANDING.NEVER_FAILED
    ? { kind: PALETTE_NOTICE.FAILED, line: PEOPLE_FAILED_LINE, onRetry: retry }
    : { kind: PALETTE_NOTICE.READING, line: PEOPLE_READING_LINE };
}

function inboxNotice(search: InboxSearch): PaletteNotice | undefined {
  if (search.reading) return { kind: PALETTE_NOTICE.READING, line: INBOX_READING_LINE };

  return search.failed
    ? { kind: PALETTE_NOTICE.FAILED, line: INBOX_FAILED_LINE, onRetry: search.onRetry }
    : undefined;
}

function messagesNotice(search: MessageSearchRead): PaletteNotice | undefined {
  if (search.reading) return { kind: PALETTE_NOTICE.READING, line: MESSAGE_HIT_WORDS.READING };

  return search.failed
    ? { kind: PALETTE_NOTICE.FAILED, line: MESSAGE_HIT_WORDS.FAILED, onRetry: search.onRetry }
    : undefined;
}

function automationsNotice(
  tasks: Pick<TasksControl, "signedIn" | "workspace" | "workspaces" | "listFailed">,
  automations: Pick<ReturnType<typeof useAutomations>, "read" | "reload">,
): PaletteNotice | undefined {
  const { read, reload: onRetry } = automations;

  if (tasks.workspace === undefined) {
    const coming = tasks.signedIn && tasks.workspaces.length === 0 && !tasks.listFailed;

    return coming ? { kind: PALETTE_NOTICE.READING, line: READING_AUTOMATIONS } : undefined;
  }

  if (read === undefined) return { kind: PALETTE_NOTICE.READING, line: READING_AUTOMATIONS };

  return "failure" in read
    ? { kind: PALETTE_NOTICE.FAILED, line: AUTOMATIONS_FAILED_LINE, onRetry }
    : undefined;
}

function NoticeLine({ notice }: { notice: PaletteNotice }): React.JSX.Element {
  if (notice.kind === PALETTE_NOTICE.FAILED) {
    return (
      <ErrorState failure={unreadShown(FAILURE_SURFACE.PALETTE_READ)} onRetry={notice.onRetry}>
        {notice.line}
      </ErrorState>
    );
  }

  return (
    <NoteLine look={NOTE_LINE_LOOK.INSET} status={notice.kind === PALETTE_NOTICE.READING}>
      {notice.line}
    </NoteLine>
  );
}

function fileRow(path: string, open: (path: string) => void): PaletteRow {
  return {
    ...fileLook(path),
    replayMasked: true,
    loose: true,
    card: <FileCard path={path} />,
    onChoose: () => open(path),
  };
}

function arrowStep(event: React.KeyboardEvent, query: string): number {
  if (query !== "" || event.nativeEvent.isComposing) return 0;

  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return 0;

  if (event.key === SHORTCUT_KEY.LEFT.key) return -1;

  if (event.key === SHORTCUT_KEY.RIGHT.key) return 1;

  return 0;
}

function steppedFilter(
  filters: readonly PaletteFilter[],
  filter: PaletteFilter,
  step: number,
): PaletteFilter {
  const at = filters.indexOf(filter);
  const count = filters.length;

  return filters[(at + step + count) % count] ?? PALETTE_FILTER.ALL;
}

const MADE_BY_WORDS: Partial<Record<Actor["kind"], string>> = {
  [ACTOR_KIND.APP]: "app",
  [ACTOR_KIND.AGENT]: "agent",
  [ACTOR_KIND.AUTOMATION]: "automation",
};

function PaletteTaskCard({
  tasks,
  task,
}: {
  tasks: TasksControl;
  task: TaskSummary;
}): React.JSX.Element {
  const own = useNamedTask(task.id, tasks.typedNames) ?? task;

  return homeTaskCardOf(tasks, own, useMinute());
}

function PaletteTaskMark({
  tasks,
  task,
}: {
  tasks: Pick<TasksControl, "typedNames">;
  task: TaskSummary;
}): React.JSX.Element {
  return <TaskRowStatus task={useNamedTask(task.id, tasks.typedNames) ?? task} />;
}

function taskDetail(
  task: TaskSummary,
  repositories: readonly { readonly repository: string | null }[],
): string | undefined {
  return task.repository === null ? undefined : repositoryLabel(task.repository, repositories);
}

function taskRows(
  tasks: TasksControl,
  every: readonly TaskSummary[],
  members: readonly WorkspaceMember[] | undefined,
  open: (taskId: string) => void,
  showAgent: TasksControl["onShowAgent"],
  originOf: (task: TaskSummary) => Actor | undefined,
): readonly UndrawnRow[] {
  const listedId = tasks.workspace?.id;
  const carded = { ...tasks, onShowAgent: showAgent };

  const repositories = [...new Set(every.map((task) => task.repository))].map((repository) => ({
    repository,
  }));

  const listedMembers = (task: TaskSummary) =>
    task.workspaceId === listedId ? members : undefined;

  const readerOf = (task: TaskSummary) => ({
    members: listedMembers(task),
    readerId: tasks.me,
    memberCount: tasks.workspaces.find((each) => each.id === task.workspaceId)?.memberCount,
  });

  const elsewhereOf = (task: TaskSummary): Workspace | undefined =>
    listedId === undefined || task.workspaceId === listedId
      ? undefined
      : tasks.workspaces.find((each) => each.id === task.workspaceId);

  const keyOf = (task: TaskSummary): PaletteRow["taskKey"] => {
    const home = tasks.workspaces.find((each) => each.id === task.workspaceId);

    return home === undefined || task.number === undefined
      ? undefined
      : { workspaceName: home.name, number: task.number };
  };

  const taskOf = (task: TaskSummary): UndrawnRow => {
    const elsewhere = elsewhereOf(task);
    const numbered = keyOf(task);

    const key =
      numbered === undefined ? undefined : taskKey(numbered.workspaceName, numbered.number);

    const createdBy = task.createdBy?.name ?? null;
    const assignedTo = task.assignee?.name ?? null;
    const origin = originOf(task);
    const madeBy = origin === undefined ? null : actorName(origin);

    const words: RowWords = {
      label: task.name,
      terms: [
        task.name,
        key,
        task.repository,
        elsewhere?.name ?? null,
        assignedTo,
        createdBy,
        madeBy,
        origin === undefined ? null : MADE_BY_WORDS[origin.kind],
      ].filter((term) => term !== null && term !== undefined),
      taskKey: numbered,
    };

    return undrawnRow(task.id, words, () => {
      const worn = assigneeFace(task, readerOf(task));
      const detail = taskDetail(task, repositories);

      return {
        replayMasked: true,
        icon: tabLook({ kind: TAB_KIND.PLAN, name: task.name, status: task.status }).icon,
        detail:
          madeBy === null
            ? detail
            : [detail, `by ${madeBy}`].filter((each) => each !== undefined).join(" · "),
        workspace: elsewhere,
        card: <PaletteTaskCard tasks={carded} task={task} />,
        endMark: (
          <>
            {worn === undefined ? null : <AssigneeFaceMark face={worn} />}
            <PaletteTaskMark tasks={carded} task={task} />
          </>
        ),
        people: [...new Set([assignedTo, createdBy])].filter((name) => name !== null),
        onChoose: () => open(task.id),
      };
    });
  };

  const listed = (task: TaskSummary) => listedId === undefined || task.workspaceId === listedId;

  const pinnedFirst = (each: readonly TaskSummary[]) => {
    const { pinned, rest } = sidebarTasks(each);

    return [...pinned, ...orderTasks(rest)];
  };

  const here = every.filter(listed);
  const elsewhere = every.filter((task) => !listed(task));

  return [...pinnedFirst(here).map(taskOf), ...pinnedFirst(elsewhere).map(taskOf)];
}

interface PanelOfferDoors {
  readonly account: string | undefined;
  readonly onNewLocal: ((agentId: string) => void) | undefined;
}

function paletteEntries(entry: AddEntry): readonly AddEntry[] {
  const { submenu, ...row } = entry.row;

  if (row.disabled !== undefined) return [];

  if (submenu === undefined) return [entry];

  return submenu.rows
    .filter((choice) => choice.disabled === undefined)
    .map((choice) => ({
      row: { ...row, detail: choice.label, terms: [row.label, choice.label] },
      endMark: isValidElement(choice.end) ? choice.end : undefined,
      card: choice.card,
      onPick: () => submenu.onPick(choice.id),
    }));
}

function agentRows(
  tasks: TasksControl,
  taskAgents: AgentsControl,
  rows: TaskListRows,
  inboxWaiting: readonly AppInboxTask[],
  inboxStanding: InboxStanding,
  doors: PanelOfferDoors,
  show: (pick: () => void) => void,
  changes: {
    readonly people: ReadonlyMap<string, HeldPeople>;
    readonly pullRequests: readonly TaskPullRequestLine[];
  },
  directory: EditReader,
): readonly PaletteRow[] {
  const taskId = tasks.activeTaskId;

  if (taskId === undefined) return [];
  const taskName = rows.task(taskId)?.name;
  const waiting = inboxWaiting.find((each) => each.taskId === taskId)?.items.length ?? 0;

  const inbox = inboxEntries(taskAgents, waiting, () => tasks.onShowInbox({ taskId }));

  const agents = agentEntries(tasks.mainTabs, taskAgents, directory).map((entry) => ({
    ...entry,
    onPick: () => tasks.onShowAgent(taskId, entry.row.id),
  }));

  const pages = tasks.pages ?? [];

  const places = holdsTaskPanel(tasks, inboxStanding)
    ? panelOffers({
        taskId,
        panel: tasks.sidePanel,
        agents: taskAgents,
        pages,
        account: doors.account,
        onNewLocal: doors.onNewLocal,
        viewedAgent: undefined,
        pullRequests: changes.pullRequests,
        plan: openPlanStanding(tasks, rows),
        cards: {
          agents: taskAgents,
          held: NOTHING_HELD,
          pagePlace: { taskId },
          shownAgent: undefined,
          onOpenAgent: (agentId) => show(() => tasks.onShowAgent(taskId, agentId)),
          people: changes.people,
        },
      })
        .filter((entry) => entry.row.section !== undefined)
        .flatMap(paletteEntries)
        .map((entry) => ({
          ...entry,
          onPick: () => {
            tasks.onStandTask();
            entry.onPick();
          },
        }))
    : [];

  const entries: readonly AddEntry[] = [...inbox, ...agents, ...places];

  const standing = entries.map(({ row, endMark, card, onPick, agent }) => {
    const heading = row.section === ADD_SECTION.LOCAL ? row.section : undefined;

    const detail = Predicate.isString(row.detail) ? row.detail : undefined;
    const named = [heading, taskName].filter((word) => word !== undefined);

    return {
      replayMasked: true,
      icon: row.icon,
      label: row.label,
      detail:
        [heading, detail, taskName].filter((word) => word !== undefined).join(" · ") || undefined,
      endMark,
      card:
        card ??
        (agent === undefined ? undefined : (
          <AgentCard
            subject={agentSubject(taskAgents, agent.id, NOTHING_HELD, false)}
            models={taskAgents.models}
          />
        )),
      terms: [...(row.terms ?? [row.label]), ...named],
      onChoose: () => show(onPick),
    };
  });

  return [...standing, ...archivedAgentRows(tasks, taskAgents, taskName, show, directory)];
}

function runRows(
  offer: RunOffer | undefined,
  tasks: Pick<TasksControl, "activeTaskId">,
  rows: Pick<TaskListRows, "task">,
  show: (pick: () => void) => void,
): readonly PaletteRow[] {
  const taskName =
    tasks.activeTaskId === undefined ? undefined : rows.task(tasks.activeTaskId)?.name;

  return runPaletteRows(offer).map((row) => ({
    replayMasked: true,
    icon: row.icon,
    label: row.label,
    detail: [row.detail, taskName].filter((word) => word !== undefined).join(" · "),
    command: row.keyed ? APP_COMMAND.RUN_ACTION : undefined,
    terms: [row.label, row.detail],
    onChoose: () => show(row.onPress),
  }));
}

function archivedAgentRows(
  tasks: Pick<TasksControl, "agentView" | "onShowAgent">,
  agents: AgentsControl,
  taskName: string | undefined,
  show: (pick: () => void) => void,
  directory: EditReader,
): readonly PaletteRow[] {
  return (agents.archived ?? []).map((agent) => {
    const look = tabLook({
      kind: TAB_KIND.AGENT,
      name: agentName(agent, agents.models),
      agent,
    });

    return {
      ...look,
      replayMasked: true,
      detail: [taskName, ARCHIVED_WORD].filter((word) => word !== undefined).join(" · "),
      endMark: agentSummaryEnd(agent, directory),
      card: (
        <AgentCard
          subject={agentSubject(agents, agent.id, NOTHING_HELD, false)}
          models={agents.models}
        />
      ),
      terms: [look.label, ...(taskName === undefined ? [] : [taskName])],
      onChoose: () =>
        show(() =>
          agent.taskId === null
            ? tasks.agentView.onOpen(agent.id)
            : tasks.onShowAgent(agent.taskId, agent.id),
        ),
    };
  });
}

function peopleRows(
  members: readonly WorkspaceMember[] | undefined,
  readerId: string | undefined,
  open: (userId: string) => void,
): readonly PaletteRow[] {
  return memberRows(members, readerId).map((row) => ({
    replayMasked: true,
    icon: row.icon,
    label: row.label,
    detail: row.detail,
    terms: row.terms,
    card: row.card,
    onChoose: () => open(row.member.userId),
  }));
}

function automationRows(
  automations: readonly AutomationSummary[],
  workspaceName: string | undefined,
  now: number,
  open: (automationId: string) => void,
): readonly PaletteRow[] {
  return automations.map((automation) => {
    const trigger = automationTriggerText(automation.trigger, automation.repositories ?? [], now);

    return {
      replayMasked: true,
      icon: <ActorMark actor={automationActor(automation)} size={ACTOR_SIZE.INLINE} />,
      label: automation.name,
      detail: automation.taskName === null ? trigger : `${trigger} · ${automation.taskName}`,
      card: <AutomationCard automation={automation} workspaceName={workspaceName} />,
      terms: [automation.name, trigger, automation.taskName].filter((term) => term !== null),
      onChoose: () => open(automation.id),
    };
  });
}

function snippetOf(
  words: readonly string[],
  seen: readonly string[],
  tokens: readonly string[],
): string | undefined {
  const missing = tokens.filter((token) => !matchesTokens(seen, [token]));

  for (const line of words) {
    if (seen.includes(line)) continue;
    const lowered = line.toLowerCase();
    const token = missing.find((each) => lowered.includes(each));

    if (token === undefined) continue;
    const at = lowered.indexOf(token);
    const from = Math.max(0, at - SNIPPET_REACH);
    const to = Math.min(line.length, at + token.length + SNIPPET_REACH);

    return `${from > 0 ? "…" : ""}${line.slice(from, to).trim()}${to < line.length ? "…" : ""}`;
  }

  return undefined;
}

function inboxWords(
  { holder, item }: InboxListed<InboxAnyHolder>,
  wordsOf: InboxSearch["wordsOf"],
  links: PlainLinkNames,
): RowWords {
  const title = storedTitle(item.title, links);

  return { label: title, terms: [title, holderName(holder)], keywords: wordsOf(item) };
}

function inboxRow(
  listed: InboxListed<InboxAnyHolder>,
  words: RowWords,
  seams: {
    readonly readerId: string | undefined;
    readonly models: AgentsControl["models"];
    readonly tokens: readonly string[];
    readonly now: number;
    readonly open: (listed: InboxListed<InboxAnyHolder>) => void;
  },
): UndrawnRow {
  const { holder, item } = listed;

  return undrawnRow(item.id, words, () => {
    const name = holderName(holder);
    const snippet = snippetOf(words.keywords ?? [], [item.title, words.label, name], seams.tokens);

    return {
      replayMasked: true,
      icon: inboxItemGlyph(item),
      detail: snippet === undefined ? name : `${name} · ${snippet}`,
      endMark: <InboxItemEnd listed={listed} now={seams.now} readerId={seams.readerId} />,
      card: (
        <InboxItemCard
          listed={listed}
          now={seams.now}
          models={seams.models}
          readerId={seams.readerId}
        />
      ),
      onChoose: () => seams.open(listed),
    };
  });
}

function messageRow(
  { hit, opening }: OpenedMessageHit,
  seams: {
    readonly workspaceName: string | undefined;
    readonly now: number;
    readonly open: (opening: MessageHitOpening) => void;
  },
): PaletteRow {
  const label = [messageHitWho(hit), messageHitWhere(hit, seams.workspaceName)]
    .filter((words) => words !== undefined)
    .join(" · ");

  return {
    replayMasked: true,
    icon: <MessageHitAuthorIcon hit={hit} />,
    label,
    terms: [label],
    snippet: {
      title: <MessageHitTitle hit={hit} workspaceName={seams.workspaceName} />,
      text: hit.snippet,
      ranges: messageHitMarks(hit),
    },
    endMark: <Time at={hit.at} now={seams.now} hint={false} />,
    onChoose: () => seams.open(opening),
  };
}

const PLACE_COMMANDS: ReadonlySet<AppCommand> = new Set([
  APP_COMMAND.TASKS,
  APP_COMMAND.INBOX,
  APP_COMMAND.DRAFTS,
  APP_COMMAND.SEARCH,
  APP_COMMAND.AUTOMATIONS,
  APP_COMMAND.SETTINGS,
  APP_COMMAND.KEYBOARD_SHORTCUTS,
  APP_COMMAND.ADMIN,
]);

const OPEN_THING_COMMANDS: readonly AppCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.COPY_FULL_TRANSCRIPT,
  APP_COMMAND.COMMENT_ON_SELECTION,
  APP_COMMAND.REPLY_TO_SELECTION,
  APP_COMMAND.MENTION_LINES,
  APP_COMMAND.INSERT_PICTURE,
  APP_COMMAND.TOGGLE_READ,
  APP_COMMAND.OPEN_IN_TASK,
  APP_COMMAND.MARK_TASK_DONE,
  APP_COMMAND.OPEN_ON_GITHUB,
];

const OWN_ROW_COMMANDS: ReadonlySet<AppCommand> = new Set([
  APP_COMMAND.PIN,
  APP_COMMAND.VERSION_HISTORY,
  APP_COMMAND.RUN_ACTION,
]);

function openThingCommands(inbox: InboxStanding): readonly AppCommand[] {
  return OPEN_THING_COMMANDS.filter((command) => command !== APP_COMMAND.TOGGLE_READ || inbox.open);
}

const OPEN_THING_LAST_COMMANDS: readonly AppCommand[] = [APP_COMMAND.DELETE];

const OPEN_THING_ALL: ReadonlySet<AppCommand> = new Set([
  ...OPEN_THING_COMMANDS,
  ...OPEN_THING_LAST_COMMANDS,
  ...OWN_ROW_COMMANDS,
]);

const GO_TO_COMMANDS = LISTED_COMMANDS.filter((command) => PLACE_COMMANDS.has(command));

const WINDOW_COMMANDS = LISTED_COMMANDS.filter(
  (command) => !PLACE_COMMANDS.has(command) && !OPEN_THING_ALL.has(command),
);

function commandLabel(command: AppCommand): string {
  return isKeyedCommand(command) ? shortcutLabel(command) : appCommandLabel(command);
}

function actionLabel(command: AppCommand): string {
  const label = commandLabel(command);

  return PLACE_COMMANDS.has(command) ? `Go to ${label.toLowerCase()}` : label;
}

function actionRows(
  commands: readonly AppCommand[],
  run: (command: AppCommand) => void,
): readonly PaletteRow[] {
  return commands.flatMap((command) => {
    const listed =
      LISTED_COMMANDS.includes(command) &&
      command !== APP_COMMAND.COMMAND_PALETTE &&
      command !== APP_COMMAND.COPY_LINK &&
      appCommandOffered(command);

    if (!listed) return [];

    const label = actionLabel(command);

    return [
      {
        icon: panelCommandOf(command)?.icon ?? null,
        label,
        command: isKeyedCommand(command) ? command : undefined,
        terms: [label],
        onChoose: () => run(command),
      },
    ];
  });
}

function goToRows(run: (command: AppCommand) => void): readonly PaletteRow[] {
  return Object.values(GO_TO).flatMap((place) =>
    actionRows([GO_TO_COMMAND[place]], run).map((row) => ({
      ...row,
      icon: GO_TO_GLYPH[place],
      label: GO_TO_TITLE[place],
      terms: [GO_TO_TITLE[place]],
      command: undefined,
    })),
  );
}

function managerRows(
  managers: readonly ListedAgent[] | undefined,
  open: (agentId: string) => void,
): readonly PaletteRow[] {
  return (managers ?? []).map((agent) => {
    const label = agent.title ?? MANAGER_WORD;

    return {
      icon:
        agent.face === undefined ? (
          <GLYPH.MANAGER />
        ) : (
          <ManagerGlyph face={agent.face} status={agent.status} />
        ),
      label,
      terms: [label],
      replayMasked: true,
      onChoose: () => open(agent.id),
    };
  });
}

function tabAgentOf(tab: TasksControl["mainTabs"]["tab"]): string | undefined {
  return tab === undefined || isOverviewTab(tab) || tab.kind !== STRIP_TAB_KIND.AGENT
    ? undefined
    : tab.agent;
}

function listedAgentRow(
  agent: ListedAgent,
  tasks: Pick<TasksControl, "agents" | "agentView" | "onShowAgent">,
  rows: TaskListRows,
  directory: EditReader,
  show: (pick: () => void) => void,
): PaletteRow {
  const look = tabLook({
    kind: TAB_KIND.AGENT,
    name: agentName(agent, tasks.agents.models),
    agent,
  });

  const taskName = agent.taskId === null ? undefined : rows.task(agent.taskId)?.name;

  return {
    ...look,
    replayMasked: true,
    detail: taskName,
    endMark: agentSummaryEnd(agent, directory),
    terms: [look.label, ...(taskName === undefined ? [] : [taskName])],
    onChoose: () =>
      show(() =>
        agent.taskId === null
          ? tasks.agentView.onOpen(agent.id)
          : tasks.onShowAgent(agent.taskId, agent.id),
      ),
  };
}

type InboxStanding = Pick<InboxView, "open" | "chosen">;

function holdsTaskPanel(tasks: Pick<TasksControl, "agentView">, inbox: InboxStanding): boolean {
  return tasks.agentView.agentId === undefined && !inbox.open;
}

function copyLinkRows(
  links: readonly LinkAtHand[],
  copy: (held: LinkAtHand) => void,
): readonly PaletteRow[] {
  const item = PANEL_COMMAND.COPY_LINK;

  return links.map((held, index) => {
    const label = `${commandWords(item, COMMAND_PLACE.PALETTE)} to ${held.thing}`;

    return {
      icon: item.icon,
      label,
      detail: held.name,
      command: index === 0 ? item.command : undefined,
      terms: [label, ...COPY_LINK_TERMS],
      onChoose: () => copy(held),
    };
  });
}

function panelTabRows(
  tasks: TasksControl,
  rows: TaskListRows,
  inbox: InboxStanding,
  show: (pick: () => void) => void,
): readonly PaletteRow[] {
  if (tasks.region.kind !== TASK_REGION.READY || !holdsTaskPanel(tasks, inbox)) return [];
  const plan = openPlanStanding(tasks, rows);

  return DRAWN_KINDS.map((tab) => {
    const { icon } = tabLook({ kind: TAB_KIND.PANEL, tab, plan });
    const label = `Show ${SIDE_PANEL_TAB_KIND[tab].label.toLowerCase()}`;

    const pick = () => {
      tasks.onStandTask();
      tasks.sidePanel.onChoose(tab);
    };

    return { icon, label, terms: [label], onChoose: () => show(pick) };
  });
}

function readMarkRows(
  tasks: Pick<TasksControl, "region">,
  reads: ReadMarks,
  choose: (run: () => void) => void,
): readonly PaletteRow[] {
  if (tasks.region.kind !== TASK_REGION.READY) return [];
  const { task } = tasks.region;

  if (task.id !== reads.watched) return [];

  const item = markReadItem(
    { unread: reads.markedUnread(task.id), onMark: (unread) => reads.mark(task, unread) },
    shortcutSubject(SHORTCUT_SUBJECT.TASK, task.id),
  );

  return [
    {
      icon: item.icon,
      label: item.label,
      command: actingCommand(item),
      terms: [item.label],
      onChoose: () => choose(item.onSelect),
    },
  ];
}

function taskCommandRows(
  tasks: TasksControl,
  rows: TaskListRows,
  writes: Pick<TaskRelationWrites, "onRemoveTaskParent">,
  standing: Pick<StandingWrites, "onSettleTasks">,
  reads: ReadMarks,
  rename: OpenTaskRename | undefined,
  choose: (run: () => void) => void,
): readonly PaletteRow[] {
  const task = reads.watched === undefined ? undefined : taskOf(tasks, rows, reads.watched);

  if (task === undefined) return [];
  const renamed = rename?.taskId === task.id ? rename.begin : undefined;

  const commands: readonly { item: PanelCommand; run: () => void }[] = [
    ...(renamed === undefined ? [] : [{ item: PANEL_COMMAND.RENAME_TASK, run: renamed }]),
    { item: PANEL_COMMAND.VERSION_HISTORY, run: () => tasks.onOpenHistory(task.id) },
    {
      item: PANEL_COMMAND.ADD_RELATION,
      run: () => tasks.onAddRelation(task.id, TASK_RELATION_KIND.SUB_TASK),
    },
    ...(task.parentTaskId === undefined
      ? []
      : [{ item: PANEL_COMMAND.REMOVE_PARENT, run: () => writes.onRemoveTaskParent(task.id) }]),
    ...(settleOffered(task, SETTLED_STATUS.CANCELED)
      ? [
          {
            item: PANEL_COMMAND.CANCEL_TASK,
            run: () => standing.onSettleTasks([task.id], SETTLED_STATUS.CANCELED),
          },
        ]
      : []),
  ];

  return commands.map(({ item, run }) => {
    const label = commandWords(item, COMMAND_PLACE.PALETTE);

    return {
      icon: item.icon,
      label,
      command: item.command,
      terms: [label],
      onChoose: () => choose(run),
    };
  });
}

const REMOVE_MANAGER = "Remove Manager";

function taskManagerRows(
  tasks: TasksControl,
  rows: TaskListRows,
  reads: ReadMarks,
  choices: readonly ListedAgent[],
  managerNow: (agentId: string) => ListedAgent | undefined,
  searched: boolean,
  setStanding: StandingDoor["set"],
  choose: (run: () => void) => void,
): readonly PaletteRow[] {
  const task = reads.watched === undefined ? undefined : taskOf(tasks, rows, reads.watched);

  if (task === undefined || !searched) return [];
  const current = task.manager?.agentId;

  const { managers, clearable } = taskManagerChoicesOf(
    choices,
    current === undefined ? undefined : managerNow(current),
  );

  const offered = managers
    .filter((agent) => agent.id !== current)
    .map((agent): PaletteRow => {
      const name = agent.title ?? MANAGER_WORD;
      const label = `Set ${MANAGER_WORD} to ${name}`;

      return {
        icon: <ManagerMark face={agent.face} />,
        label,
        terms: [label, name],
        replayMasked: true,
        onChoose: () => choose(() => void setStanding(task, { managerAgentId: agent.id })),
      };
    });

  return current === undefined || !clearable
    ? offered
    : [
        ...offered,
        {
          icon: <GLYPH.MANAGER />,
          label: REMOVE_MANAGER,
          terms: [REMOVE_MANAGER],
          onChoose: () => choose(() => void setStanding(task, { managerAgentId: null })),
        },
      ];
}

function useOpenThingKeys(
  tasks: TasksControl,
  rows: TaskListRows,
  inboxStanding: InboxStanding,
  reads: ReadMarks,
): void {
  const inbox = inboxStanding.open;

  const task =
    inbox || reads.watched === undefined ? undefined : taskOf(tasks, rows, reads.watched);

  const toggleRead =
    task === undefined ? undefined : () => reads.mark(task, !reads.markedUnread(task.id));

  useAppCommand(APP_COMMAND.TOGGLE_READ, toggleRead);
}

function settingsPageRows(
  capabilities: readonly HostCapability[],
  open: (page: SettingsView) => void,
): readonly PaletteRow[] {
  return SETTINGS_PAGE_LIST.filter((page) => settingsPageShown(page, capabilities)).map((page) => {
    const { title, icon } = settingsPageOf(page);

    return {
      icon,
      label: title,
      terms: [title],
      keywords: [title, SETTINGS_WORD, ...settingsPageFormerTitles(page)],
      onChoose: () => open(page),
    };
  });
}

function settingRows(
  rows: SettingsSearchInput | undefined,
  land: (entry: SettingsSearchEntry) => void,
): readonly PaletteRow[] {
  if (rows === undefined) return [];

  return settingsSearchEntries(rows).map((entry) => ({
    icon: <GearIcon />,
    label: entry.label,
    detail: resultPageWord(entry.page),
    detailShown: true,
    terms: [entry.label],
    keywords: entry.haystack,
    onChoose: () => land(entry),
  }));
}

function personFound(row: PaletteRow, tokens: readonly string[]): string | undefined {
  const people = row.people ?? [];

  if (people.length === 0 || tokens.length === 0) return undefined;

  const held = (name: string) =>
    tokens.filter((token) => matchRanges(name, [token]).length > 0).length;

  const named = people.reduce((best, name) => (held(name) > held(best) ? name : best));

  return held(named) > 0 ? named : undefined;
}

function markedIn(
  text: string,
  subject: SearchSubject,
  hit: SearchHit | undefined,
  tokens: readonly string[],
): readonly MatchRange[] {
  if (hit === undefined) return [];

  return hit.tier === SEARCH_TIER.LOOSE
    ? hitRangesIn(text, subject, hit)
    : matchRanges(text, tokens);
}

function snippetItem(
  row: PaletteRow,
  snippet: NonNullable<PaletteRow["snippet"]>,
  id: string,
): CommandItem {
  return {
    id,
    label: snippet.title,
    icon: row.replayMasked === true ? <ReplayPrivate>{row.icon}</ReplayPrivate> : row.icon,
    detail: <Highlighted text={snippet.text} ranges={snippet.ranges} />,
    detailUnder: true,
    hint: row.endMark,
    card: row.card,
    replayMasked: row.replayMasked,
    words: row.label,
    onSelect: row.onChoose,
  };
}

function paletteItem(
  row: PaletteRow,
  id: string,
  query: string,
  tokens: readonly string[],
): CommandItem {
  if (row.snippet !== undefined) return snippetItem(row, row.snippet, id);

  const subject = rowSubject(row);
  const hit = searchHit(subject, query);
  const found = personFound(row, tokens);

  const detail =
    found === undefined
      ? row.detail
      : [row.detail, found].filter((words) => words !== undefined).join(" · ");

  const words =
    detail === undefined && row.workspace === undefined ? undefined : (
      <ReplayWords masked={row.detailShown !== true}>
        {row.workspace === undefined ? null : (
          <WorkspaceRef
            workspace={row.workspace}
            name={
              <Highlighted
                text={row.workspace.name}
                ranges={markedIn(row.workspace.name, subject, hit, tokens)}
              />
            }
          />
        )}
        {row.workspace === undefined || detail === undefined ? null : " · "}
        {detail === undefined ? null : (
          <Highlighted text={detail} ranges={markedIn(detail, subject, hit, tokens)} />
        )}
      </ReplayWords>
    );

  const end =
    row.command === undefined &&
    row.endMark === undefined &&
    row.taskKey === undefined ? undefined : (
      <>
        {row.taskKey === undefined ? null : (
          <TaskKey
            workspaceName={row.taskKey.workspaceName}
            number={row.taskKey.number}
            tokens={tokens}
          />
        )}
        {row.command === undefined ? null : <Shortcut keys={commandKeys(row.command)} spoken />}
        {row.endMark}
      </>
    );

  return {
    id,
    label: <Highlighted text={row.label} ranges={hit?.label ?? []} />,
    icon: row.replayMasked === true ? <ReplayPrivate>{row.icon}</ReplayPrivate> : row.icon,
    detail: words,
    hint: end,
    card: row.card,
    replayMasked: row.replayMasked,
    words: row.label,
    onSelect: row.onChoose,
  };
}

function revealChecked(band: HTMLElement): void {
  const bar = band.querySelector<HTMLElement>('[role="radiogroup"]');
  const checked = bar?.querySelector<HTMLElement>('[aria-checked="true"]');

  if (bar === null || checked === null || checked === undefined) return;
  const start = checked.offsetLeft;
  const end = start + checked.offsetWidth;

  if (start < bar.scrollLeft) bar.scrollLeft = start;
  else if (end > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = end - bar.clientWidth;
}

function PaletteFilters({
  filters,
  filter,
  onFilter,
}: {
  filters: readonly PaletteFilter[];
  filter: PaletteFilter;
  onFilter: (filter: PaletteFilter) => void;
}): React.JSX.Element {
  const band = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (band.current !== null) revealChecked(band.current);
  }, [filter, filters]);

  return (
    <div ref={band}>
      <ChoiceBar
        label="Filter"
        items={filters.map((each) => ({ value: each, label: FILTER_LABEL[each] }))}
        value={filter}
        onChange={onFilter}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        size={CHOICE_BAR_SIZE.COMPACT}
        focus={CHOICE_BAR_FOCUS.NONE}
      />
    </div>
  );
}

function PaletteFooter({ typed, runs }: { typed: boolean; runs: boolean }): React.JSX.Element {
  const hints: FooterHint[] = [
    ...listHints(runs ? RETURN_WORD.RUN : RETURN_WORD.OPEN),
    typed ? FILTER_HINT.TYPED : FILTER_HINT.EMPTY,
  ];

  return (
    <>
      {hints.map((hint) => (
        <span key={hint.label} aria-hidden="true">
          {hint.chords.map((chord, index) => (
            <Fragment key={chord.key.accelerator}>
              {index > 0 && chord.bare !== true ? " / " : null}
              <Shortcut keys={shortcutKeys(chord)} />
            </Fragment>
          ))}{" "}
          {hint.label}
        </span>
      ))}
    </>
  );
}

const PaletteDialog = memo(function PaletteDialog({
  opening,
  filter,
  groups,
  query,
  page,
  ...dialog
}: {
  opening: number;
  filter: PaletteFilter;
  groups: readonly CommandGroup[];
  query: string;
  page: { readonly head: ReactNode } | undefined;
} & Pick<
  CommandDialogProps,
  | "open"
  | "onOpenChange"
  | "placeholder"
  | "onQueryChange"
  | "empty"
  | "band"
  | "onKeyDown"
  | "inputRef"
  | "onExited"
>): React.JSX.Element {
  const [selected, setSelected] = useState(FIRST_ROW);
  const [chosenUnder, setChosenUnder] = useState({ opening, filter });

  if (chosenUnder.opening !== opening || chosenUnder.filter !== filter) {
    setChosenUnder({ opening, filter });
    setSelected(FIRST_ROW);
  }

  const runs = groups.some(
    (group) =>
      group.id === PALETTE_FILTER.COMMANDS && group.items.some((item) => item.id === selected),
  );

  return (
    <CommandDialog
      {...dialog}
      label="Command palette"
      groups={groups}
      query={query}
      selected={selected}
      onSelectedChange={setSelected}
      presentation={page === undefined ? COMMAND_PRESENTATION.DIALOG : COMMAND_PRESENTATION.PAGE}
      head={page?.head}
      foot={page === undefined ? <PaletteFooter typed={query !== ""} runs={runs} /> : undefined}
    />
  );
});

interface PaletteSettings {
  readonly rows: SettingsSearchInput | undefined;
  readonly capabilities: readonly HostCapability[];
  readonly onViewChange: (view: SettingsView, sub?: SettingsSubPage) => void;
}

interface PaletteOpening {
  readonly count: number;
  readonly fromPanel: boolean;
}

interface PaletteDrawn {
  readonly onTabChange: (tab: AppPanelTab) => void;
  readonly tasks: TasksControl;
  readonly links: CopyLink;
  readonly settings: PaletteSettings;
  readonly rows: TaskListRows;
  readonly inboxStanding: InboxStanding;
  readonly reads: ReadMarks;
  readonly recent: SearchRecent;
  readonly renameOffer: OpenTaskRename | undefined;
  readonly landing: RefObject<(() => void) | undefined>;
  readonly standing: StandingWrites;
  readonly standingDoor: StandingDoor;
}

interface PaletteStanding {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onExited: () => void;
  readonly opening: PaletteOpening;
}

const NO_CAPABILITIES: readonly HostCapability[] = [];

const NOT_OPENED: PaletteOpening = { count: 0, fromPanel: false };

interface PaletteTyped {
  readonly opening: PaletteOpening;
  readonly filter: PaletteFilter;
  readonly query: string;
}

function typedAfresh(opening: PaletteOpening): PaletteTyped {
  return { opening, filter: PALETTE_FILTER.ALL, query: "" };
}

const PaletteBody = memo(function PaletteBody({
  open,
  onOpenChange: setOpen,
  onExited,
  opening,
  onTabChange,
  tasks,
  links,
  settings,
  rows,
  inboxStanding,
  reads,
  recent,
  renameOffer,
  landing,
  standing,
  standingDoor,
}: PaletteDrawn & PaletteStanding): React.JSX.Element {
  const phone = usePhoneRoom();
  const inboxWaiting = useInboxWaitingTasks();
  const directory = useWorkspaceDirectory(tasks.workspace);
  const [kept, setTyped] = useState(() => typedAfresh(opening));
  const { filter, query } = kept.opening === opening ? kept : typedAfresh(opening);

  const setFilter = useCallback(
    (chosen: PaletteFilter) =>
      setTyped((was) => ({
        ...(was.opening === opening ? was : typedAfresh(opening)),
        filter: chosen,
      })),
    [opening],
  );

  const setQuery = useCallback(
    (typed: string) =>
      setTyped((was) => ({
        ...(was.opening === opening ? was : typedAfresh(opening)),
        query: typed,
        ...(phone && typed.trim() === "" ? { filter: PALETTE_FILTER.ALL } : undefined),
      })),
    [opening, phone],
  );

  const offered = tasks.activeTaskId === undefined ? TASKLESS_FILTERS : PALETTE_FILTERS;
  const demo = useAppStateSlice(selectDemoRun) === true;

  const filters = useMemo(
    () => offered.filter((each) => !(demo && each === PALETTE_FILTER.SETTINGS)),
    [offered, demo],
  );

  if (!filters.includes(filter)) setFilter(PALETTE_FILTER.ALL);
  const openings = opening.count;
  const fromPanel = opening.fromPanel;
  const keystrokes = useKeystrokeSpans(PANEL_SPAN.KEYSTROKE_COMMAND_PALETTE);
  const chosen = useRef<(() => void) | undefined>(undefined);
  const shown = useRef(false);
  const stood = useRef<readonly CommandGroup[]>([]);

  useEffect(() => {
    if (open) {
      shown.current = true;

      return;
    }

    if (!shown.current) return;
    shown.current = false;
    const run = chosen.current;
    chosen.current = undefined;
    run?.();
  }, [open]);

  const choose = useCallback(
    (run: () => void) => {
      chosen.current = run;
      setOpen(false);
    },
    [setOpen],
  );

  const automationsDoor = useAutomationsDoor(tasks);
  const inboxDoor = useInboxDoor(tasks);
  const searchDoor = useSearchDoor(tasks);
  const openHit = useOpenMessageHit(tasks);
  const collections = useTaskListCollections();

  const { placeLeave } = tasks;

  const onTasks = useCallback(
    (run: () => void) =>
      choose(() => placeLeave.arrive(run, () => onTabChange(APP_PANEL_TAB.TASKS))),
    [choose, onTabChange, placeLeave],
  );

  const land = ({ page, sub, id }: SettingsSearchEntry) =>
    choose(() => {
      settings.onViewChange(page, sub);
      landing.current?.();
      landing.current = landOnSettingsRow(id);
    });

  const openPage = (page: SettingsView) =>
    choose(() => {
      landing.current?.();
      landing.current = undefined;
      settings.onViewChange(page);
    });

  const sought = useDeferredValue(open ? query : "");
  const owedReturn = useRef<string | undefined>(undefined);
  useEffect(() => {
    const owed = owedReturn.current;

    if (!open) owedReturn.current = undefined;

    if (!open || owed === undefined || sought !== query) return;
    owedReturn.current = undefined;

    if (owed !== query) return;
    const items = stood.current.flatMap((group) => group.items);
    items.find((item) => item.disabled !== true)?.onSelect();
  }, [open, sought, query]);

  const keyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Enter" && sought !== query) {
        event.preventDefault();
        owedReturn.current = query;

        return;
      }

      const step = arrowStep(event, query);

      if (step !== 0) {
        event.preventDefault();
        setFilter(steppedFilter(filters, filter, step));

        return;
      }

      const pressed = commandForKey(
        [APP_COMMAND.COMMAND_PALETTE, APP_COMMAND.BACK, APP_COMMAND.FORWARD],
        event.nativeEvent,
      );

      if (pressed === undefined) return;
      event.preventDefault();

      if (pressed === APP_COMMAND.COMMAND_PALETTE) setOpen(false);
      else setFilter(steppedFilter(filters, filter, pressed === APP_COMMAND.BACK ? -1 : 1));
    },
    [sought, query, filter, filters, setOpen, setFilter],
  );

  const tokens = searchTokens(sought);
  const pageEmpty = phone && filter === PALETTE_FILTER.ALL && tokens.length === 0;
  const membersRead = useTransportLiveRead(workspaceMembersQuery(tasks.workspace?.id));
  const members = heldValue(membersRead.held)?.members;

  const tasksShown =
    open && tasks.signedIn && (filter === PALETTE_FILTER.ALL || filter === PALETTE_FILTER.TASKS);

  const everyTask = useNamedTasksAtRest(
    tasks.typedNames,
    NAMED_ORDER.STARTED,
    undefined,
    tasksShown,
  );

  const originOf = useTaskOrigin(tasksShown);

  useServiceTaskSearch(sought, tasksShown && tasks.listRead);

  const taskList = useMemo(
    () =>
      tasksShown
        ? taskRows(
            tasks,
            everyTask,
            members,
            (id) => onTasks(() => tasks.onSelect(id)),
            (taskId, agentId) => onTasks(() => tasks.onShowAgent(taskId, agentId)),
            originOf,
          )
        : [],
    [tasksShown, tasks, everyTask, members, onTasks, originOf],
  );

  const relationWrites = useTaskRelationWrites();
  const limit = filter === PALETTE_FILTER.ALL && !phone ? KIND_ROWS.ALL : KIND_ROWS.FILTERED;
  const openLocal = useOpenLocalTab(tasks.sidePanel, noFocusMove);
  const taskPullRequests = useTaskPullRequests(tasks.activeTaskId ?? "");
  const idleAgents = useMemo(() => placeAgents(tasks.agents), [tasks.agents]);
  const taskAgents = useTaskAgents(open ? tasks.agents : idleAgents);

  const changesPeople = useChangesPeopleOf(
    useMemo(
      () =>
        changesOffers(taskPullRequests, taskAgents).map(
          ({ address }) => [tabKey(changesTab(address)), address] as const,
        ),
      [taskPullRequests, taskAgents],
    ),
  );

  const changes = { people: changesPeople, pullRequests: taskPullRequests };

  const showShell = useShowShellTab(tasks.sidePanel, noFocusMove);

  const terminalsRun = useAppStateSlice(selectCapability(HOST_CAPABILITY.TERMINALS)) === true;

  const runAgentId = tasks.sidePanel.agent;

  const runAgent = taskAgents.agents?.find(
    (agent) => agent.id === runAgentId && agent.archivedAt === undefined,
  );

  const runOffer = useRunActions(
    runAgent,
    open,
    runAgent === undefined || !terminalsRun
      ? undefined
      : (terminal) => showShell(runAgent.id, terminal),
  );

  const offerDoors: PanelOfferDoors = {
    account: useWindowAccount(),
    onNewLocal:
      useAppStateSlice(selectCapability(HOST_CAPABILITY.LOCAL_TERMINALS)) === true
        ? (agentId) => openLocal(agentId, true)
        : undefined,
  };

  const taskId = tasks.activeTaskId;
  const repository = (taskId === undefined ? undefined : rows.task(taskId))?.repository ?? null;

  const filesOpen =
    holdsTaskPanel(tasks, inboxStanding) && taskId !== undefined && repository !== null;

  const filesAsked = open && filesOpen && (filter === PALETTE_FILTER.FILES || tokens.length > 0);

  const inboxAsked =
    open &&
    tasks.signedIn &&
    (filter === PALETTE_FILTER.ALL || filter === PALETTE_FILTER.INBOX || tokens.length > 0);

  const inboxSearch = useInboxSearch(tasks, inboxAsked, sought);
  const linkNames = usePlainLinkNames();

  const inboxList = useMemo(
    () =>
      inboxAsked
        ? inboxSearch.items.map((listed) => ({
            listed,
            words: inboxWords(listed, inboxSearch.wordsOf, linkNames),
          }))
        : [],
    [inboxAsked, inboxSearch.items, inboxSearch.wordsOf, linkNames],
  );

  const messagesAsked =
    open && tasks.signedIn && (filter === PALETTE_FILTER.ALL || filter === PALETTE_FILTER.MESSAGES);

  const messageSearch = useMessageSearch(sought, tasks.workspace?.id, messagesAsked);

  const messageHits = useMemo(() => openedMessageHits(messageSearch.hits), [messageSearch.hits]);

  const automationsAsked =
    open && tasks.signedIn && (filter === PALETTE_FILTER.AUTOMATIONS || tokens.length > 0);

  const automations = useAutomations(automationsAsked ? tasks.workspace?.id : undefined);
  const now = useMinute();

  const agentsAsked =
    open &&
    tasks.signedIn &&
    (filter === PALETTE_FILTER.ALL || filter === PALETTE_FILTER.AGENTS || tokens.length > 0);

  const managerChoices = useManagerChoices(
    tasks.signedIn && open && tasks.agentsCarried ? tasks.workspace?.id : undefined,
  );

  const workspaceAgents = useUnarchivedAgents(
    agentsAsked && tasks.agentsCarried ? tasks.workspace?.id : undefined,
  );

  const listedAgents = useMemo(
    () =>
      (workspaceAgents ?? [])
        .filter((agent) => agent.kind !== AGENT_KIND.MANAGER)
        .toSorted((a, b) => agentLastMovedAt(b) - agentLastMovedAt(a)),
    [workspaceAgents],
  );

  const filesPlace =
    taskId === undefined || repository === null ? undefined : { taskId, repository };

  const { held: filesRead, retry: retryFiles } = useTransportLiveRead(
    repositoryPathsQuery(filesPlace, filesAsked ? {} : { rests: true }),
  );

  const held = filesOpen ? filesHeld(filesRead) : undefined;

  const paths = held?.read === FILES_READ.LISTED ? held.paths : undefined;
  const fileQuery = filter === PALETTE_FILTER.FILES || tokens.length > 0 ? sought : undefined;
  const blankFiles = fileQuery !== undefined && searchTokens(fileQuery).length === 0;

  const rankedPaths = useMemo(
    () =>
      paths === undefined || fileQuery === undefined
        ? []
        : ranked(paths, fileQuery, limit, (path) => pathScore(path, fileQuery)),
    [paths, fileQuery, limit],
  );

  const listedPaths = useMemo(
    () => (paths === undefined || !blankFiles ? undefined : new Set(paths)),
    [paths, blankFiles],
  );

  const matchedPaths =
    paths === undefined || listedPaths === undefined
      ? rankedPaths
      : leadingPaths(paths, listedPaths, filesAtHand(tasks.sidePanel), limit);

  const byRow = (row: PaletteRow) => rowScore(row, sought);
  const runCommand = (command: AppCommand) => choose(() => runAppCommand(command));

  const undrawnOf = {
    [PALETTE_FILTER.TASKS]: () => taskList,
    [PALETTE_FILTER.INBOX]: () =>
      inboxList.map(({ listed, words }) =>
        inboxRow(listed, words, {
          readerId: tasks.me,
          models: tasks.agents.models,
          tokens,
          now,
          open: (chosen) =>
            onTasks(() => inboxDoor.openItem({ ...anyChoiceOf(chosen), opened: true })),
        }),
      ),
  } as const;

  const tiersOf = {
    [PALETTE_FILTER.THIS_TASK]: () => [
      [
        ...agentRows(
          tasks,
          taskAgents,
          rows,
          inboxWaiting,
          inboxStanding,
          offerDoors,
          onTasks,
          changes,
          directory,
        ),
        ...runRows(runOffer, tasks, rows, onTasks),
      ],
    ],
    [PALETTE_FILTER.AGENTS]: () =>
      agentsAsked
        ? [
            managerRows(managerChoices, (agentId) =>
              onTasks(() => tasks.agentView.onOpen(agentId)),
            ),
            listedAgents.map((agent) => listedAgentRow(agent, tasks, rows, directory, onTasks)),
          ]
        : [],
    [PALETTE_FILTER.PEOPLE]: () => [
      peopleRows(members, tasks.me, (userId) => onTasks(() => tasks.onOpenPerson(userId))),
    ],
    [PALETTE_FILTER.AUTOMATIONS]: () => [
      automationRows(
        automations.read !== undefined && "automations" in automations.read
          ? automations.read.automations
          : [],
        tasks.workspace?.name,
        now,
        (automationId) =>
          onTasks(() => automationsDoor.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId })),
      ),
    ],
    [PALETTE_FILTER.COMMANDS]: () => [
      [
        ...copyLinkRows(links.linksAt(fromPanel), (held) => choose(() => links.copy(held))),
        ...actionRows(openThingCommands(inboxStanding), runCommand),
        ...readMarkRows(tasks, reads, choose),
        ...taskCommandRows(tasks, rows, relationWrites, standing, reads, renameOffer, choose),
        ...taskManagerRows(
          tasks,
          rows,
          reads,
          managerChoices,
          (agentId) => collections.agents.get(agentId),
          tokens.length > 0,
          standingDoor.set,
          choose,
        ),
        ...panelTabRows(tasks, rows, inboxStanding, onTasks),
        ...actionRows(OPEN_THING_LAST_COMMANDS, runCommand),
        ...actionRows(GO_TO_COMMANDS, runCommand),
        ...actionRows(WINDOW_COMMANDS, runCommand),
      ].map((row) => ({ ...row, loose: true })),
    ],
    [PALETTE_FILTER.SETTINGS]: () => [
      settingsPageRows(settings.capabilities, openPage),
      settingRows(settings.rows, land),
    ],
  } as const satisfies Record<
    Exclude<
      PaletteKind,
      keyof typeof undrawnOf | typeof PALETTE_FILTER.FILES | typeof PALETTE_FILTER.MESSAGES
    >,
    () => readonly (readonly PaletteRow[])[]
  >;

  const openMessageHit = (opening: MessageHitOpening) => onTasks(() => openHit(opening));

  const seeAllRow = (): PaletteRow => ({
    icon: <GLYPH.SEARCH />,
    label: MESSAGE_SEARCH_VIEW_WORDS.SEE_ALL,
    terms: [MESSAGE_SEARCH_VIEW_WORDS.SEE_ALL],
    onChoose: () => onTasks(() => searchDoor.open(query)),
  });

  const workspaceName = tasks.workspace?.name;

  const messageRowOf = (opened: OpenedMessageHit) =>
    messageRow(opened, { workspaceName, now, open: openMessageHit });

  const openFile = (path: string) =>
    onTasks(() => {
      tasks.onStandTask();
      tasks.sidePanel.onOpenFile({ path });
    });

  const rowsFor = (kind: Exclude<PaletteKind, typeof PALETTE_FILTER.MESSAGES>) => {
    if (kind === PALETTE_FILTER.FILES) {
      return (filesOpen ? matchedPaths : []).map((path) => fileRow(path, openFile));
    }

    if (kind === PALETTE_FILTER.TASKS || kind === PALETTE_FILTER.INBOX) {
      return ranked(undrawnOf[kind](), sought, limit, (row) =>
        subjectScore(row.subject, sought),
      ).map((row) => row.draw());
    }

    return tiersOf[kind]()
      .flatMap((tier) => ranked(tier, sought, limit, byRow))
      .slice(0, limit);
  };

  const kinds = filters.filter((each): each is PaletteKind =>
    filter === PALETTE_FILTER.ALL ? each !== PALETTE_FILTER.ALL : each === filter,
  );

  const noticeOf = {
    [PALETTE_FILTER.TASKS]: () => tasksNotice(tasks),
    [PALETTE_FILTER.THIS_TASK]: () => undefined,
    [PALETTE_FILTER.AGENTS]: () =>
      filter === PALETTE_FILTER.AGENTS ? tasksNotice(tasks) : undefined,
    [PALETTE_FILTER.INBOX]: () => (inboxAsked ? inboxNotice(inboxSearch) : undefined),
    [PALETTE_FILTER.MESSAGES]: () => (messagesAsked ? messagesNotice(messageSearch) : undefined),
    [PALETTE_FILTER.PEOPLE]: () => peopleNotice(tasks, membersRead),
    [PALETTE_FILTER.AUTOMATIONS]: () =>
      automationsAsked ? automationsNotice(tasks, automations) : undefined,
    [PALETTE_FILTER.FILES]: () =>
      fileQuery === undefined ? undefined : filesNotice(filesOpen, held, retryFiles),
    [PALETTE_FILTER.COMMANDS]: () => undefined,
    [PALETTE_FILTER.SETTINGS]: () => undefined,
  } as const satisfies Record<PaletteKind, () => PaletteNotice | undefined>;

  const noticeFor = (kind: PaletteKind): PaletteNotice | undefined => {
    const notice = noticeOf[kind]();

    return filter === PALETTE_FILTER.ALL && notice?.kind === PALETTE_NOTICE.SAID
      ? undefined
      : notice;
  };

  const cut =
    filesOpen &&
    filter === PALETTE_FILTER.FILES &&
    held?.read === FILES_READ.LISTED &&
    held.truncated;

  const noteOf = (section: PaletteSection): ReactNode =>
    section.notice !== undefined ? (
      <NoticeLine notice={section.notice} />
    ) : cut && section.kind === PALETTE_FILTER.FILES ? (
      TRUNCATED_LINE
    ) : undefined;

  const pageGroups = (): readonly DrawnSection[] => {
    const tasksById = new Map(undrawnOf[PALETTE_FILTER.TASKS]().map((row) => [row.id, row]));
    const inboxById = new Map(undrawnOf[PALETTE_FILTER.INBOX]().map((row) => [row.id, row]));

    const recentShown = recentRows<UndrawnRow, UndrawnRow, ListedAgent>(
      recent.kept,
      tasks.workspace?.id,
      {
        task: (id) => tasksById.get(id),
        thread: (id) => inboxById.get(id),
        agent: (id) => {
          const listed = collections.agents.get(id);

          return listed === undefined || listed.kind === AGENT_KIND.MANAGER
            ? managerChoices.find((manager) => manager.id === id)
            : listed;
        },
      },
    ).map((each) =>
      each.kind === SEARCH_FOUND_KIND.AGENTS
        ? listedAgentRow(each.row, tasks, rows, directory, onTasks)
        : each.row.draw(),
    );

    return [
      {
        id: PAGE_GROUP.RECENT,
        counted: PAGE_GROUP.RECENT,
        label: RECENT_WORDS.TITLE,
        rows: recentShown,
        act: {
          label: RECENT_WORDS.CLEAR,
          heard: RECENT_WORDS.CLEAR_HEARD,
          onPress: recent.onClear,
        },
      },
      {
        id: PAGE_GROUP.MANAGERS,
        counted: PAGE_GROUP.MANAGERS,
        label: GO_TO_WORDS.MANAGERS,
        rows: managerRows(managerChoices, (agentId) =>
          onTasks(() => tasks.agentView.onOpen(agentId)),
        ),
      },
      {
        id: PAGE_GROUP.GO_TO,
        counted: PAGE_GROUP.GO_TO,
        label: GO_TO_WORDS.TITLE,
        rows: goToRows(runCommand),
      },
    ];
  };

  const kindSection = (section: PaletteSection): DrawnSection => {
    const cut = phone && filter === PALETTE_FILTER.ALL && section.rows.length > KIND_ROWS.ALL;
    const label = FILTER_LABEL[section.kind];

    return {
      id: section.kind,
      counted: section.kind,
      label,
      rows: cut ? section.rows.slice(0, KIND_ROWS.ALL) : section.rows,
      note: noteOf(section),
      act: cut
        ? {
            label: SHOW_ALL,
            heard: `${SHOW_ALL} ${label.toLowerCase()}`,
            onPress: () => setFilter(section.kind),
          }
        : undefined,
    };
  };

  const messageSections = (): readonly DrawnSection[] => {
    const notice = messagesAsked ? messagesNotice(messageSearch) : undefined;

    const hits =
      filter === PALETTE_FILTER.ALL ? messageHits.slice(0, KIND_ROWS.ALL_MESSAGES) : messageHits;

    const rows = hits.length === 0 ? [] : [...hits.map(messageRowOf), seeAllRow()];

    return rows.length === 0 && notice === undefined
      ? []
      : [
          kindSection({
            kind: PALETTE_FILTER.MESSAGES,
            rows,
            notice: rows.length > 0 && notice?.kind === PALETTE_NOTICE.READING ? undefined : notice,
          }),
        ];
  };

  const rank = (): readonly CommandGroup[] => {
    const sections: readonly DrawnSection[] = pageEmpty
      ? pageGroups()
      : [
          ...kinds.flatMap((kind) => {
            if (kind === PALETTE_FILTER.MESSAGES) return messageSections();
            const rows = rowsFor(kind);
            const notice = noticeFor(kind);

            const section = {
              kind,
              rows,
              notice:
                rows.length > 0 && notice?.kind === PALETTE_NOTICE.READING ? undefined : notice,
            };

            return section.rows.length > 0 || section.notice !== undefined
              ? [kindSection(section)]
              : [];
          }),
        ];

    let place = 0;

    const items = (rows: readonly PaletteRow[], sectionId: PaletteSectionId): CommandItem[] =>
      rows.map((row) => {
        place += 1;
        const item = paletteItem(row, String(place), sought, tokens);

        return {
          ...item,
          onSelect: () => {
            appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.COMMAND_PALETTE_PICK, {
              palette_kind: PALETTE_SECTION_EVENT[sectionId],
              palette_filter: PALETTE_FILTER_EVENT[filter],
              had_query: tokens.length > 0,
            });
            item.onSelect();
          },
        };
      });

    return sections.flatMap(({ rows, counted, ...section }) => {
      const group = { ...section, items: items(rows, counted) };

      return group.items.length > 0 || group.note !== undefined ? [group] : [];
    });
  };

  if (open) stood.current = sought === query ? rank() : stood.current;

  useSurfaceOpenSpan({
    kind: SURFACE_KIND.COMMAND_PALETTE,
    subject: SURFACE_KIND.COMMAND_PALETTE,
    shown: open,
    first: FIRST_DRAW.STORED,
    rows: stood.current.reduce((count, group) => count + group.items.length, 0),
  });

  const found = !pageEmpty && stood.current.some((group) => group.items.length > 0);
  const filtersShown = !phone || filter !== PALETTE_FILTER.ALL || found;

  const band = useMemo(
    () => <PaletteFilters filters={filters} filter={filter} onFilter={setFilter} />,
    [filters, filter, setFilter],
  );

  return (
    <PaletteDialog
      open={open}
      page={
        phone
          ? {
              head: (
                <PhoneHead
                  place="search"
                  start={<PhoneBack back={{ label: "Back", onPress: () => setOpen(false) }} />}
                  title={SEARCH_TITLE}
                  end={null}
                />
              ),
            }
          : undefined
      }
      opening={openings}
      onOpenChange={setOpen}
      onExited={onExited}
      placeholder={filterPlaceholder(filter)}
      groups={stood.current}
      filter={filter}
      query={query}
      onQueryChange={setQuery}
      empty={cut ? `${NOTHING_MATCHES}. ${TRUNCATED_LINE}` : NOTHING_MATCHES}
      band={filtersShown ? band : undefined}
      onKeyDown={keyDown}
      inputRef={keystrokes}
    />
  );
});

function OpenPalette({
  open,
  onOpenChange,
  onExited,
  opening,
  doors,
  ...standing
}: Omit<PaletteDrawn, "links" | "settings" | "renameOffer"> &
  PaletteStanding & { readonly doors: SettingsDoors }): React.JSX.Element {
  const settings = useSettingsPanel(doors);
  const links = useFollowedLinks();
  const { data: features } = useEarlyAccessFeatures();

  const drawn: PaletteDrawn = {
    ...standing,
    links,
    settings: {
      rows: settings === undefined ? undefined : settingsRowsInput({ ...settings, features }),
      capabilities: settings?.capabilities ?? NO_CAPABILITIES,
      onViewChange: doors.onViewChange,
    },
    renameOffer: useTaskRenameOffer(),
  };

  const held = useRef(drawn);

  if (open) held.current = drawn;

  return (
    <MemberDirectory workspace={held.current.tasks.workspace} readerId={held.current.tasks.me}>
      <PaletteBody
        {...held.current}
        open={open}
        onOpenChange={onOpenChange}
        onExited={onExited}
        opening={opening}
      />
    </MemberDirectory>
  );
}

export function CommandPalette({
  available,
  tab,
  onTabChange,
  tasks,
  doors,
}: {
  readonly available: boolean;
  readonly tab: AppPanelTab;
  readonly onTabChange: (tab: AppPanelTab) => void;
  readonly tasks: TasksControl;
  readonly doors: SettingsDoors;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(NOT_OPENED);
  const { drawn, onExited } = useDrawnThroughExit(open);

  if (open && !available) setOpen(false);
  useOverlayHold(open);

  useAppCommand(
    APP_COMMAND.COMMAND_PALETTE,
    available
      ? () => {
          const fromPanel = inSidePanel(document.activeElement);
          setOpening((was) => ({ count: was.count + 1, fromPanel }));

          setOpen(true);
        }
      : undefined,
  );

  const inboxStanding = useInboxView(tasks);
  const rows = useTaskListRows(tasks.typedNames);
  const reads = useReadMarks();
  useOpenThingKeys(tasks, rows, inboxStanding, reads);

  const recent = useSearchRecent({
    accountId: tasks.me,
    workspaceId: tasks.workspace?.id,
    taskId: tasks.activeTaskId,
    itemId: inboxStanding.chosen?.itemId,
    agentPageId: tasks.agentView.agentId,
    agentTabId: tabAgentOf(tasks.mainTabs.tab),
  });

  const landing = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (tab !== APP_PANEL_TAB.SETTINGS) landing.current?.();
  }, [tab]);
  useEffect(() => () => landing.current?.(), []);

  const standing = useStandingWrites(tasks.typedNamesNow);
  const standingDoor = useStandingDoor(tasks);

  return (
    <>
      {drawn ? (
        <OpenPalette
          open={open}
          onOpenChange={setOpen}
          onExited={onExited}
          opening={opening}
          doors={doors}
          onTabChange={onTabChange}
          tasks={tasks}
          rows={rows}
          inboxStanding={inboxStanding}
          reads={reads}
          recent={recent}
          landing={landing}
          standing={standing}
          standingDoor={standingDoor}
        />
      ) : null}
      {standing.dialog}
      {standingDoor.dialog}
    </>
  );
}
