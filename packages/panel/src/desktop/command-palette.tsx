/**
 * command-palette.tsx -- ⌘K: the tasks, the open task's agents and files, the workspace's Managers and agents, the Inbox's items, the workspace's automations, every command the window can run now, and the Settings pages and settings, found by typing, in a dialog over the window.
 *
 * The palette is `@repo/ui`'s command dialog (`@repo/ui/command`), its
 * rows the window's menu rows, under a row of filters as Cursor's palette has them: All, then
 * one kind each. All lists each kind's best few rows under its heading, and
 * a filter that kind's alone, as many as are worth reading. ← and → step
 * through the filters while the search field is empty, and ⌘[ and ⌘] at
 * any time, where they mean Back and Forward elsewhere; once anything is
 * typed, ← and → move the caret, as in any text field. A press on a filter
 * chooses it. The palette ranks the rows itself with the one tiered scorer
 * (`@repo/features/search-score`), so each kind keeps its own best few however
 * many rows the others hold, and marks in each row what found it. Letters
 * typed in order find only a file and a command, whose words are typed by
 * their first letters, so "thm" finds no Theme setting.
 *
 * It decides nothing about a command: it lists the commands whose control is
 * on screen and able right now (`app-commands.ts`), so a row runs exactly
 * what its shortcut would, Delete task's question included, and it opens a
 * task through the same select the sidebar does, which takes its ask back
 * when the host does not open the task. A command is worded, marked, and
 * keyed as the menus that offer it are, from the window's one list
 * (`command-items.tsx`), and one whose only key is Esc, the window's step
 * back, is no row at all. Each task names its repository
 * beside it, so two tasks of one name can be told apart, and hangs the
 * task's card beside its row, as its sidebar row does. An agent opens its tab as the column's "+" would, hanging
 * its tab's card beside its row while the pointer rests on it, as every
 * place naming an agent does (`agent-ref.tsx`), and an archived agent, which
 * says so, its own page, a subagent
 * its tab as the side panel's "+" would, a file in a tab of its own as one
 * chosen in a File tab's tree would, a Settings page opens as the Settings
 * sidebar's row for it does, and a setting lands on its row as the settings
 * search does. The pages are the sidebar's own list, and a page found ranks
 * above every setting found, so "appearance" offers the page before its rows. The
 * files are the open task's repository read whole in the one listing the File
 * tab's search reads, the first time a file is searched, and fuzzy-matched on
 * their paths.
 *
 * The Agents filter lists the listed workspace's Managers first, each in its
 * face, then every unarchived agent of it the window's task list carries,
 * the one moved last first, each beside its task's name; under All, once
 * anything is typed, those it found. A Manager opens its page, and an agent
 * its tab on its task, or its own page where it has no task.
 *
 * The Inbox's items are the listed workspace's, as the window's Inbox lists
 * them, followed the first time the Inbox is searched (`use-inbox-search.ts`):
 * each found by its title and its task's or automation's name, and else by
 * anything its thread says, the words that found it then said beside its
 * task's name. One chosen opens in the Inbox, as its row there would.
 *
 * The automations are the listed workspace's, followed the first time they
 * are searched, as the Inbox's items are: each found by its name, what fires
 * it, and its task's name, hanging its card beside its row, as every place
 * naming one does. One chosen opens its page, as its row on the Automations
 * page would.
 *
 * It is the nearest layer while it stands: no key pressed in it goes on to
 * the window, so Escape closes the palette and nothing else, and no chord
 * changes what stands behind it. Closing hands focus
 * back to whatever had it, and only then runs what was chosen, so a command
 * acts from where the developer was, as its shortcut would have. It then
 * fades out as the dialog does.
 *
 * Every row's id is its place in the list, never words: the dialog writes it
 * into an attribute, which the session recording does not mask
 * (`session-replay.ts`), and two tasks may share a name. The search reads
 * each row's words instead.
 */

import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { automationTriggerText } from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { fileName } from "@repo/features/code-ref-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { holderName, type InboxAnyHolder, type InboxListed } from "@repo/features/inbox-list-model";
import { formatCount } from "@repo/features/number-format";
import type { PlainLinkNames } from "@repo/features/place-chip-model";
import { cardTitle } from "@repo/features/plain-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SEARCH_FOUND_KIND, SHOW_ALL } from "@repo/features/search-found-model";
import {
  GO_TO,
  GO_TO_TITLE,
  GO_TO_WORDS,
  type GoTo,
  startTaskLabel,
} from "@repo/features/search-go-to-model";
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
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import { orderTasks, repositoryLabel } from "@repo/features/task-list-model";
import {
  TASK_CREATE_RELATION_KIND,
  TASK_RELATION_KIND,
  TASK_TREE_BOUNDS,
  TASK_TREE_ENTRY,
  type TaskPullRequestLine,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  SETTLED_STATUS,
  settleOffered,
  sidebarTasks,
  TASK_MARK,
  TASK_REGION,
} from "@repo/features/tasks-model";
import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import { noMatchWords, readFailedWords, readingWords, TERM, VERB } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import type {
  Workspace,
  WorkspaceMember,
  WorkspaceMembersAnswer,
} from "@repo/features/workspace-wire";
import type { AppInboxTask } from "@repo/host/app-state";
import { type ExperimentChoices, HOST_CAPABILITY, type HostCapability } from "@repo/settings";
import {
  SETTINGS_PAGE_LIST,
  type SettingsSubPage,
  type SettingsView,
  settingsSubNamed,
} from "@repo/settings/settings-views";
import {
  APP_COMMAND,
  APP_SHORTCUT_GROUPS,
  APP_SHORTCUTS,
  type AppCommand,
  appCommandLabel,
  commandForKey,
  isKeyedCommand,
  type KeyedCommand,
  PALETTE_COMMANDS,
  SHORTCUT_KEY,
  type ShortcutChord,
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
  ACTOR_KIND,
  type Actor,
  actorName,
  assigneeFace,
  type EditReader,
} from "@repo/ui/actor-model";
import {
  COMMAND_FILTER,
  COMMAND_PRESENTATION,
  CommandDialog,
  type CommandDialogProps,
  type CommandGroup,
  type CommandItem,
} from "@repo/ui/command";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask, ReplayWords } from "@repo/ui/session-replay-marks";
import { changesTab, fileTab, inTaskOrder, STRIP_TAB_KIND, tabKey } from "@repo/ui/tab-strip-model";
import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import {
  Fragment,
  isValidElement,
  memo,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { useBillingShown } from "../billing.js";
import {
  COMMAND_PLACE,
  commandWords,
  PANEL_COMMAND,
  type PanelCommand,
  panelCommandOf,
} from "../command-items.js";
import { DRAFT_PLACE, useDraftWriter } from "../composer-drafts.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { useInboxOn } from "../inbox-on.js";
import { type InboxView, useInboxView } from "../inbox-route.js";
import { type CopyLink, inSidePanel, type LinkAtHand } from "../links-at-hand.js";
import { workspaceMembersQuery, workspaceMembersRetryMutation } from "../live-reads.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { memberRows } from "../member-rows.js";
import { PANEL_SPAN, useKeystrokeSpans } from "../panel-spans.js";
import { PANEL_TAB, type PanelTab } from "../panel-tabs.js";
import { useAutomationsDoor, useInboxDoor } from "../places/routed-doors.js";
import { Highlighted } from "../search-field.js";
import { settingsPageOf } from "../settings/pages.js";
import { settingsPageShown } from "../settings/settings-rows.js";
import {
  landOnSettingsRow,
  resultPageWord,
  type SettingsSearchInput,
  settingsSearchEntries,
} from "../settings-search.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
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
import { refusedAnswer, taskTreeQueryOptions } from "../tasks/repository-reads.js";
import { type RunOffer, runPaletteRows, useRunActions } from "../tasks/run-actions-button.js";
import { ManagerGlyph, openPlanStanding, TAB_KIND, tabLook } from "../tasks/tab-look.js";
import { markReadItem, type OpenTaskRename, useTaskRenameOffer } from "../tasks/task-menu-items.js";
import { ManagerMark, TaskKey } from "../tasks/task-standing.js";
import { useOpenTerminal } from "../tasks/terminal-commands.js";
import { TERMINAL_ASK } from "../tasks/terminal-entry.js";
import { TERMINAL_KIND } from "../tasks/terminal-session.js";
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
import { isOverviewTab } from "../tasks/use-main-tabs.js";
import { type PinWrites, usePinWrites } from "../tasks/use-pin-writes.js";
import { useServiceTaskSearch } from "../tasks/use-service-task-search.js";
import { SIDE_PANEL_TAB_KIND, type SidePanelControl } from "../tasks/use-side-panel.js";
import { type StandingWrites, useStandingWrites } from "../tasks/use-standing-writes.js";
import { type ReadMarks, useReadMarks } from "../tasks/use-task-looks.js";
import { useTaskOrigin } from "../tasks/use-task-origin.js";
import {
  type TaskRelationWrites,
  useTaskRelationWrites,
} from "../tasks/use-task-relation-writes.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useOpenTerminalTab, useShowShellTab } from "../tasks/use-terminal-session.js";
import { useUnarchivedAgents } from "../tasks/use-workspace-agents.js";
import { useWindowAccount } from "../tasks/window-account.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";
import { useExperimentsIn } from "../workspace-experiments.js";
import { actingCommand } from "./action-menu.js";
import { agentEntries } from "./agent-entries.js";
import { inboxEntries } from "./main-tabs.js";
import { MobileBar } from "./mobile-bar.js";
import { PhoneHead } from "./phone-head.js";
import { useSearchRecent } from "./search-recent.js";
import {
  ADD_SECTION,
  changesOffers,
  offeredPanelKinds,
  panelOffers,
  SIDE_PANEL_HOLDER,
} from "./side-panel.js";
import type { AddEntry } from "./strip-tabs.js";
import { taskOf } from "./task-actions.js";
import { homeTaskCardOf, TaskRowStatus } from "./task-card.js";
import { type StandingDoor, useStandingDoor } from "./task-row-parts.js";
import { useAutomations } from "./use-automations.js";
import { WorkspaceRef } from "./workspace-ref.js";

/** The kinds of row the palette lists, each a filter of its own after All, in the order the filters stand. */
const PALETTE_FILTER = {
  ALL: "all",
  TASKS: "plans",
  THIS_TASK: "this-task",
  AGENTS: "agents",
  INBOX: "inbox",
  PEOPLE: "people",
  AUTOMATIONS: "automations",
  FILES: "files",
  COMMANDS: "commands",
  SETTINGS: "settings",
} as const;

type PaletteFilter = (typeof PALETTE_FILTER)[keyof typeof PALETTE_FILTER];

type PaletteKind = Exclude<PaletteFilter, typeof PALETTE_FILTER.ALL>;

const PALETTE_FILTERS: readonly PaletteFilter[] = Object.values(PALETTE_FILTER);

/** The filters while no task is open, which offer no This task, since it would list nothing. */
const TASKLESS_FILTERS: readonly PaletteFilter[] = PALETTE_FILTERS.filter(
  (each) => each !== PALETTE_FILTER.THIS_TASK,
);

/** Each filter's name, which is also each kind's heading under All. */
const FILTER_LABEL = {
  [PALETTE_FILTER.ALL]: "All",
  [PALETTE_FILTER.TASKS]: "Tasks",
  [PALETTE_FILTER.THIS_TASK]: "This task",
  [PALETTE_FILTER.AGENTS]: "Agents",
  [PALETTE_FILTER.INBOX]: "Inbox",
  [PALETTE_FILTER.PEOPLE]: "People",
  [PALETTE_FILTER.AUTOMATIONS]: "Automations",
  [PALETTE_FILTER.FILES]: "Files",
  [PALETTE_FILTER.COMMANDS]: "Commands",
  [PALETTE_FILTER.SETTINGS]: "Settings",
} as const satisfies Record<PaletteFilter, string>;

/** What the search field asks for: the product's name under All, and the kind, as it stands mid-sentence, under its filter. */
function filterPlaceholder(filter: PaletteFilter): string {
  return filter === PALETTE_FILTER.ALL
    ? `Search ${PRODUCT_NAME}`
    : `Search ${FILTER_LABEL[filter].toLowerCase()}`;
}

/** How many rows a kind lists: its best few under All, and as many as are worth reading under its own filter. */
const KIND_ROWS = {
  ALL: 5,
  FILTERED: 50,
} as const;

/** What a phone's Search page is called, at its head. */
const SEARCH_TITLE = "Search";

/** The command each place Go to lists runs, the one its "Go to" row under Commands runs. */
const GO_TO_COMMAND = {
  [GO_TO.AUTOMATIONS]: APP_COMMAND.AUTOMATIONS,
  [GO_TO.SETTINGS]: APP_COMMAND.SETTINGS,
} as const satisfies Record<GoTo, AppCommand>;

/** The glyph each place Go to lists leads with, the one its sidebar row or its page leads with. */
const GO_TO_GLYPH = {
  [GO_TO.AUTOMATIONS]: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  [GO_TO.SETTINGS]: <EntityGlyph kind={ENTITY_KIND.SETTINGS} />,
} as const satisfies Record<GoTo, React.JSX.Element>;

/** The groups only a phone's Search page lists, each by its own key. */
const PAGE_GROUP = {
  RECENT: "recent",
  MANAGERS: "managers",
  GO_TO: "go-to",
  START: "start",
} as const;

/** What a Manager with no title yet is called. */
const MANAGER_WORD = "Manager";

/** The first row's id: rows are known by their place in the list, from one. */
const FIRST_ROW = "1";

/** Nothing to move: a terminal opened from ⌘K stands in the side panel, as one opened from the panel's "+" does. */
const noFocusMove = (): void => undefined;

/** What the list says where no row stands and no source is still to answer, as every menu says it. */
const NOTHING_MATCHES = noMatchWords(TERM.RESULT);

/** How far the read of the open task's files has come: asked, listed, or not listed and why. */
const FILES_READ = {
  READING: "reading",
  LISTED: "listed",
  MISSED: "missed",
  FAILED: "failed",
} as const;

/** The open task's repository as the palette read it, whole, in one listing: its files by path, or why they were not listed. */
type FilesRead =
  | { read: typeof FILES_READ.READING }
  | { read: typeof FILES_READ.LISTED; paths: readonly string[]; truncated: boolean }
  | { read: typeof FILES_READ.MISSED; notice: string }
  | { read: typeof FILES_READ.FAILED };

/** What the Files filter says while no plan with a repository stands open, as under an agent's page. */
const NO_REPOSITORY_LINE = "Open a task with a repository to search its files.";

/** What the Files filter says where the read did not land, beside its Retry. */
const FILES_MISSED_LINE = "The files could not be read.";

/** What the Files filter says while the repository is read. */
const READING_LINE = readingWords(`the repository's ${TERM.FILE.many}`);

/** What the Tasks filter says while the account's tasks are first read, and where that read did not land. */
const TASKS_READING_LINE = readingWords(`your ${TERM.TASK.many}`);
const TASKS_FAILED_LINE = readFailedWords(`your ${TERM.TASK.many}`);

/** What the Inbox filter says while its items are first read, and where a read did not land. */
const INBOX_READING_LINE = readingWords("your inbox");
const INBOX_FAILED_LINE = "Your inbox could not be read.";

/** How many characters of an item's words a row says on either side of the word that found it. */
const SNIPPET_REACH = 40;

/** What the People filter says while the listed workspace's members are read, and where that read did not land. */
const PEOPLE_READING_LINE = readingWords(`the workspace's ${TERM.MEMBER.many}`);
const PEOPLE_FAILED_LINE = "The workspace's members could not be read.";

/** What the Automations filter says where the listed workspace's automations could not be read. */
const AUTOMATIONS_FAILED_LINE = "Your automations could not be read.";

/** What the list says in place of "No results match": a line of its own, a source still reading, or one refused. */
const PALETTE_NOTICE = {
  SAID: "said",
  READING: "reading",
  FAILED: "failed",
} as const;

/** A notice and its words, a refusal with the Retry that reads its source again. */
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

/** What the Files filter says under a listing cut short at the wire's bound. */
const TRUNCATED_LINE = `Only the repository's first ${formatCount(TASK_TREE_BOUNDS.MAX_RECURSIVE_ENTRIES)} entries are searched.`;

/** A footer hint: the chords it names and what they do. */
interface FooterHint {
  chords: readonly ShortcutChord[];
  label: string;
}

/** What Return does to the row chosen, as the footer says it: a command runs, and a thing opens. */
const RETURN_WORD = {
  RUN: "Run",
  OPEN: VERB.OPEN,
} as const;

/**
 * The footer's hints for the list's own keys, which are bare: ↑ and ↓, and
 * Return, worded for the row chosen. Escape is not among them, because
 * every dialog closes on it and saying so is noise.
 */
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

/**
 * The Filter hint, naming the keys that step the filters now: ← and → while
 * the search field is empty, ⌘[ and ⌘] once anything is typed, when the
 * arrows are the caret's.
 */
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

/** The word a Settings page is also found by, beside its own name, so "settings" lists the pages. */
const SETTINGS_WORD = "Settings";

/** What an archived agent's detail says of it. */
const ARCHIVED_WORD = "Archived";

/**
 * Whether a command's only key is Esc: the window's step back out of what
 * stands, Exit settings and Back to inbox list among them, which the
 * Keyboard shortcuts page names but which is a key to press rather than a
 * command to find, so the palette lists none of them.
 */
function escapeOnly(command: KeyedCommand): boolean {
  return APP_SHORTCUTS[command].chord.key === SHORTCUT_KEY.ESCAPE;
}

/**
 * The one-step keys the palette lists none of: a step to the next or the
 * previous thing, or a move of the row or tab that has the keyboard, each of
 * which acts on where the keyboard stood, which opening the palette took it
 * from, so a row chosen there would step once from somewhere else. Their
 * chords and the Keyboard shortcuts page still name them.
 */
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

/** The commands the palette lists: the Keyboard shortcuts page's but the Esc-only and the one-step, then the menu bar's own chordless commands, then its own, the sidebar's view of its tasks. */
const LISTED_COMMANDS: readonly AppCommand[] = [
  ...APP_SHORTCUT_GROUPS.flatMap((group) => group.commands).filter(
    (command) => !escapeOnly(command) && !ONE_STEP.has(command),
  ),
  APP_COMMAND.NEW_TERMINAL,
  APP_COMMAND.MARK_TASK_DONE,
  APP_COMMAND.SEND_FEEDBACK,
  ...PALETTE_COMMANDS,
];

/** Words a Copy link row is found by beside its name. */
const COPY_LINK_TERMS = ["link", "share", "url"] as const;

/** One row as the palette draws it, the words its search reads, and what choosing it does. */
interface PaletteRow {
  icon?: React.ReactNode;
  label: string;
  /** Muted words after the name: a task's repository, an agent's task, a setting's page. */
  detail?: string | undefined;
  /** Whether its detail is the app's own words, a setting's page, shown in a screen recording; every other row's detail names a person's thing, a repository, a task, or a link's subject, and stays masked. */
  detailShown?: boolean | undefined;
  /** The workspace a task is in where that is not the one listed, named by its tile and name before the detail. */
  workspace?: Workspace | undefined;
  /** The mark at the row's end: a failed agent's, or a task's face of who is on it (`assigneeFace`) and its row's mark (`TaskRowStatus`). */
  endMark?: React.JSX.Element | undefined;
  /** A task's assignee's and creator's names, the one the query found it by said after the detail. */
  people?: readonly string[] | undefined;
  /** The card the row hangs beside it while the pointer rests on it: a task's, an agent's tab's, or a file's. */
  card?: React.ReactNode;
  /** The chord an action's row draws as keys. */
  command?: KeyedCommand | undefined;
  /** The short words the search scores, the name first. */
  terms: readonly string[];
  /** A task's key, as `ACME-42`, which stands first at its row's end as on the Tasks list's row, and which typed whole finds the task first. */
  taskKey?: { readonly workspaceName: string; readonly number: number } | undefined;
  /** Longer words the row is found by as the settings search finds it, every word of the query somewhere in them. */
  keywords?: readonly string[] | undefined;
  /** Whether letters typed in order find the row, as a file's path or a command's name. */
  loose?: boolean | undefined;
  onChoose: () => void;
  /** Whether its words name a person's thing, a task, an agent, a member, an automation, an Inbox item, or a file, kept masked in a screen recording where the palette shows its own. */
  replayMasked?: boolean | undefined;
}

/** What a row's search reads: its name, its short words, its task's key, its keywords, and whether its letters in order find it. */
type RowWords = Pick<PaletteRow, "label" | "terms" | "taskKey" | "keywords" | "loose">;

/**
 * A row ranked before it is drawn: what its search reads, and the row, drawn
 * only once the filter lists it. Note that the tasks and the Inbox's items
 * rank this way, as the files do, because a source may hold thousands, a row's
 * marks and card are most of its cost, and a filter lists fifty at most.
 */
interface UndrawnRow {
  /** What it stands for, a task's id or an Inbox item's, by which Recent finds it. */
  readonly id: string;
  readonly subject: SearchSubject;
  readonly draw: () => PaletteRow;
}

/** One kind's rows, ranked and cut to what the filter lists, and its source's notice where it stands. */
interface PaletteSection {
  kind: PaletteKind;
  rows: readonly PaletteRow[];
  notice: PaletteNotice | undefined;
}

/**
 * What a row is searched by: its name, its other short words, its task's
 * key, its keywords, and, for a file or a command, its letters in order.
 */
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

/** How well what a row is searched by answers the query, by the tier it meets; 0 where it meets none. */
function subjectScore(subject: SearchSubject, query: string): number {
  return searchHit(subject, query)?.score ?? 0;
}

/** How well a row answers the query, by the tier it meets; 0 where it meets none. */
function rowScore(row: PaletteRow, query: string): number {
  return subjectScore(rowSubject(row), query);
}

/** The row of the thing `id`, ranked by its `words` and drawn with the rest of it, by `draw`, only once it is listed. */
function undrawnRow(
  id: string,
  words: RowWords,
  draw: () => Omit<PaletteRow, keyof RowWords>,
): UndrawnRow {
  return { id, subject: rowSubject(words), draw: () => ({ ...draw(), ...words }) };
}

/**
 * How well a path answers the query, as its row would: asked only of a path
 * holding every letter typed, since the repository may hold tens of
 * thousands and most hold none of a query's rarer letters.
 */
function pathScore(path: string, query: string): number {
  const lowered = path.toLowerCase();

  for (const letter of query.toLowerCase()) {
    if (letter.trim() !== "" && !lowered.includes(letter)) return 0;
  }

  return searchHit({ label: fileName(path), lines: [path], loose: true }, query)?.score ?? 0;
}

/**
 * The items that match the query, best first, as many as `limit`, ties
 * left in the order given. A blank query matches every item in that order.
 */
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

/**
 * The open task's files at hand, each once: its file tabs the strip draws,
 * in the strip's order, a tab moved among them included (`inTaskOrder`).
 */
function filesAtHand(
  panel: Pick<SidePanelControl, "files" | "order">,
  taskId: string | undefined,
): readonly string[] {
  const drawn = panel.files.filter((file) => file.browsedOn === taskId);
  const placed = inTaskOrder(drawn, panel.order, (file) => fileTab(file.path));

  return [...new Set(placed.map((file) => file.path))];
}

/**
 * The paths Files lists with nothing typed, as many as `limit`: those of
 * `leading` the listing holds first, in their order, then the rest in the
 * listing's. Note that the rest is walked only as far as the limit, since
 * it is asked on every render.
 */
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

/** The repository's listing as the palette holds it: its files alone, by path, or why not. */
function filesOf(answer: TasksTreeAnswer): FilesRead {
  if ("folder" in answer) {
    return {
      read: FILES_READ.LISTED,
      paths: answer.folder.entries
        .filter((entry) => entry.kind === TASK_TREE_ENTRY.FILE)
        .map((entry) => entry.name),
      truncated: answer.folder.truncated,
    };
  }

  if ("failure" in answer) return { read: FILES_READ.FAILED };

  return { read: FILES_READ.MISSED, notice: refusalLine(answer.refusal, answer.branch) };
}

/** The whole of the open task's repository, listed in one read, which the Files rows are. */
function paletteFilesQueryOptions(taskId: string | undefined) {
  return taskTreeQueryOptions(taskId === undefined ? undefined : { taskId }, "", true);
}

/** The files as the palette holds them: none before they are asked for, and reading while a read is out, a Retry's among them. */
function filesHeld(files: UseQueryResult<TasksTreeAnswer>): FilesRead | undefined {
  if (files.isFetching) return { read: FILES_READ.READING };

  if (files.isError) return filesOf(refusedAnswer(files.error));

  return files.data === undefined ? undefined : filesOf(files.data);
}

/** What the Files filter says in place of rows: why there are none to search yet, a failed read with its Retry, or nothing. */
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
    ? { kind: PALETTE_NOTICE.SAID, line: <ReplayMask>{held.notice}</ReplayMask> }
    : undefined;
}

/** What the Tasks filter says while the account's tasks have not been read, or their read did not land; nothing once they are read. */
function tasksNotice(
  tasks: Pick<TasksControl, "signedIn" | "listRead" | "listFailed" | "onRetryList">,
): PaletteNotice | undefined {
  if (!tasks.signedIn || tasks.listRead) return undefined;

  return tasks.listFailed
    ? { kind: PALETTE_NOTICE.FAILED, line: TASKS_FAILED_LINE, onRetry: tasks.onRetryList }
    : { kind: PALETTE_NOTICE.READING, line: TASKS_READING_LINE };
}

/**
 * What the People filter says while the listed workspace's members have not
 * been read, the workspaces themselves among that, or their read was
 * refused; nothing once they are read, or where no workspace is to come.
 */
function peopleNotice(
  tasks: Pick<TasksControl, "signedIn" | "workspace" | "workspaces" | "listFailed">,
  read: UseQueryResult<WorkspaceMembersAnswer>,
  retry: () => void,
): PaletteNotice | undefined {
  if (tasks.workspace === undefined) {
    const coming = tasks.signedIn && tasks.workspaces.length === 0 && !tasks.listFailed;

    return coming ? { kind: PALETTE_NOTICE.READING, line: PEOPLE_READING_LINE } : undefined;
  }

  if (read.data !== undefined) return undefined;

  return read.isError
    ? { kind: PALETTE_NOTICE.FAILED, line: PEOPLE_FAILED_LINE, onRetry: retry }
    : { kind: PALETTE_NOTICE.READING, line: PEOPLE_READING_LINE };
}

/** What the Inbox filter says while its items have not been pushed, or a push did not land; nothing once every one is. */
function inboxNotice(search: InboxSearch): PaletteNotice | undefined {
  if (search.reading) return { kind: PALETTE_NOTICE.READING, line: INBOX_READING_LINE };

  return search.failed
    ? { kind: PALETTE_NOTICE.FAILED, line: INBOX_FAILED_LINE, onRetry: search.onRetry }
    : undefined;
}

/** What the Automations filter says while the listed workspace, or its automations, have not been read, or their read did not land; nothing once they are, as People says of its members. */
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

/** A kind's notice after its rows: a refusal with Retry, a reading line a reader hears, or a line of its own, inset as the group's note is. */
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

/** A file's row, as every place names a file (`file-ref.tsx`): its type's icon, its name, and its folder after it, hanging the file's card. */
function fileRow(path: string, open: (path: string) => void): PaletteRow {
  return {
    ...fileLook(path),
    replayMasked: true,
    loose: true,
    card: <FileCard path={path} />,
    onChoose: () => open(path),
  };
}

/**
 * How many filters an arrow steps, or none: ← or → alone while the search
 * field is empty, where there is no caret to move. Once anything is typed the
 * arrows move the caret, and ⌘[ and ⌘] are what step the filters.
 */
function arrowStep(event: React.KeyboardEvent, query: string): number {
  if (query !== "" || event.nativeEvent.isComposing) return 0;

  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return 0;

  if (event.key === SHORTCUT_KEY.LEFT.key) return -1;

  if (event.key === SHORTCUT_KEY.RIGHT.key) return 1;

  return 0;
}

/** The filter `step` places from the one given among those standing, wrapping at either end. */
function steppedFilter(
  filters: readonly PaletteFilter[],
  filter: PaletteFilter,
  step: number,
): PaletteFilter {
  const at = filters.indexOf(filter);
  const count = filters.length;

  return filters[(at + step + count) % count] ?? PALETTE_FILTER.ALL;
}

/** The word a task the app or an agent made is also found by, beside its maker's name. */
const MADE_BY_WORDS: Partial<Record<Actor["kind"], string>> = {
  [ACTOR_KIND.APP]: "app",
  [ACTOR_KIND.AGENT]: "agent",
  [ACTOR_KIND.AUTOMATION]: "automation",
};

/** A task's row's card, as its sidebar row hangs it, its times counted back from the minute it is hung. */
function PaletteTaskCard({
  tasks,
  task,
}: {
  tasks: TasksControl;
  task: TaskSummary;
}): React.JSX.Element {
  // Note that the card reads its own task, since the rows are held still while only a task's agents move (`useNamedTasksAtRest`).
  const own = useNamedTask(task.id, tasks.typedNames) ?? task;

  return homeTaskCardOf(tasks, own, useMinute());
}

/** A task row's mark, the task's own as the list holds it now, so the agents' turns move this mark alone (`useNamedTasksAtRest`). */
function PaletteTaskMark({
  tasks,
  task,
}: {
  tasks: TasksControl;
  task: TaskSummary;
}): React.JSX.Element {
  return <TaskRowStatus task={useNamedTask(task.id, tasks.typedNames) ?? task} />;
}

/**
 * A task's muted words: its repository, by its name alone as the Tasks
 * list's row says it, unless another listed repository shares the name
 * (`repositoryLabel`).
 */
function taskDetail(
  task: TaskSummary,
  repositories: readonly { readonly repository: string | null }[],
): string | undefined {
  return task.repository === null ? undefined : repositoryLabel(task.repository, repositories);
}

/**
 * Every task, each in its tab's look: the listed workspace's first and every
 * other workspace's after them, naming its workspace and found by its name,
 * since opening one switches the window to it. Within each, the pinned stand
 * first and the rest by their last activity (`taskTime`), as the sidebar
 * lists them (`task-list-model.ts`'s rows). A task wears at its end its key,
 * who is on it, and its row's mark, as its sidebar row does (`assigneeFace`,
 * `TaskRowStatus`), says its repository by its name, as the Tasks list's row
 * does, and is found by its key, its assignee's name, and its creator's, a
 * key typed whole listing its task first. An agent's line on a task's card
 * opens the task on its tab through `showAgent`, which leaves the palette as
 * a row does.
 */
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

  // Note that a repository's name is weighed against each repository listed once, not against each task, since many tasks share one.
  const repositories = [...new Set(every.map((task) => task.repository))].map((repository) => ({
    repository,
  }));

  // Note that only the listed workspace's members are read, so another workspace's assignee stands by the wire's name, never as having left.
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

  // Note that a task is found by its key, as its card and the Tasks list say it, read under its own workspace's name.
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
    // Note that a task the app or an agent made says them in its detail, so it is found by them.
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

  // The pinned stand first, newest pinned first, as the sidebar's.
  const pinnedFirst = (each: readonly TaskSummary[]) => {
    const { pinned, rest } = sidebarTasks(each);

    return [...pinned, ...orderTasks(rest)];
  };

  const here = every.filter(listed);
  const elsewhere = every.filter((task) => !listed(task));

  return [...pinnedFirst(here).map(taskOf), ...pinnedFirst(elsewhere).map(taskOf)];
}

/** What the "+" rules read that only a hook can: the door a new shell is asked through where the platform runs terminals. */
interface PanelOfferDoors {
  /** The account signed in, whose cloud Browser draft a row starts. */
  readonly account: string | undefined;
  readonly onNewTerminal: ((agentId: string) => void) | undefined;
  readonly onNewLocal: ((agentId: string) => void) | undefined;
}

/**
 * An offer as ⌘K lists it: as it stands, or, for the "+"'s new Browser tab
 * on a task with several agents, whose submenu ⌘K cannot open, one row for
 * each agent's browser, named by the agent as the submenu's choice is.
 */
function paletteEntries(entry: AddEntry): readonly AddEntry[] {
  const { submenu, ...row } = entry.row;

  if (submenu === undefined) return [entry];

  return submenu.rows.map((choice) => ({
    row: { ...row, detail: choice.label, terms: [row.label, choice.label] },
    endMark: isValidElement(choice.end) ? choice.end : undefined,
    card: choice.card,
    onPick: () => submenu.onPick(choice.id),
  }));
}

/**
 * The open task's Inbox and coding agents, as the column's "+" lists them,
 * then what the side panel's "+" offers past its kinds, by its own rules
 * (`panelOffers`): the agents' Pull request tabs, the
 * plan's pages, a terminal for each agent, and a new Browser tab in each
 * agent's browser; then its archived agents (`archivedAgentRows`), each in
 * its row's look and words, found by its row's words, and beside the task's
 * name; none while no task is open. The "+"'s kinds stand under Commands as
 * Show comments and the rest (`panelTabRows`). An agent opens on its task's
 * tab, or its own page where it has no task, the Inbox the same way, and the panel's
 * places as the "+" opens them, the version history giving way to each, so
 * none opens behind what covers it.
 */
function agentRows(
  tasks: TasksControl,
  taskAgents: AgentsControl,
  rows: TaskListRows,
  inboxWaiting: readonly AppInboxTask[],
  inboxStanding: InboxStanding,
  inboxOn: boolean,
  doors: PanelOfferDoors,
  show: (pick: () => void) => void,
  changes: {
    /** Who each pull request names, as its tab last read them, by its tab's key. */
    readonly people: ReadonlyMap<string, HeldPeople>;
    /** The open task's pull requests as its lines name them. */
    readonly pullRequests: readonly TaskPullRequestLine[];
  },
  directory: EditReader,
): readonly PaletteRow[] {
  const taskId = tasks.activeTaskId;

  if (taskId === undefined) return [];
  const taskName = rows.task(taskId)?.name;
  // Note that an item main says waits on the task holds its Inbox with no agent read yet.
  const waiting = inboxWaiting.find((each) => each.taskId === taskId)?.items.length ?? 0;

  // Note that an account keeping no Inbox is offered no task's Inbox to open.
  const inbox = inboxOn
    ? inboxEntries(taskAgents, waiting, () => tasks.onShowInbox({ taskId }))
    : [];

  const agents = agentEntries(tasks.mainTabs, taskAgents, directory).map((entry) => ({
    ...entry,
    onPick: () => tasks.onShowAgent(taskId, entry.row.id),
  }));

  // Note that the plan's places open in its own panel, and in the Inbox's
  // beside an item of the plan, whose panel is the Inbox's.
  const holder = holdsTaskPanel(tasks, inboxStanding)
    ? SIDE_PANEL_HOLDER.TASK
    : SIDE_PANEL_HOLDER.INBOX;

  // Note that the Inbox's panel reads the chosen item's pages on its own (`desktop-inbox.tsx`).
  const inboxHeld = holder === SIDE_PANEL_HOLDER.INBOX;
  const pages = (inboxHeld ? tasks.inboxView.pages : tasks.pages) ?? [];

  const places = opensTaskItems(tasks, inboxStanding)
    ? panelOffers({
        holder,
        taskId,
        panel: tasks.sidePanel,
        agents: taskAgents,
        pages,
        account: doors.account,
        onNewTerminal: doors.onNewTerminal,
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
        // Note that the task's own place stands first, as a version history over it gives way, so the tab is not shown behind it.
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
    // Note that a terminal's row is named by its agent, as under the "+"'s Cloud and Local headings, which ⌘K draws none of, so the row says it.
    const heading =
      row.section === ADD_SECTION.CLOUD || row.section === ADD_SECTION.LOCAL
        ? row.section
        : undefined;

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

/**
 * The shown agent's run actions, each worded as the act it is, Run or Stop
 * and its name, beside the task's name, and the first printing ⌥⌘R where the
 * key acts on it (`run-actions-button.tsx`'s `runPaletteRows`).
 */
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

/**
 * The open plan's archived agents, in the order started, each in its tab's
 * look and found by its name as a standing one is, its detail saying it is
 * archived before the plan's name, and hanging its card. One opens its tab
 * in the plan's column, as a standing one does, where it is read and
 * brought back.
 */
function archivedAgentRows(
  tasks: TasksControl,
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
      // Note that the task leads and Archived follows, as every agent menu says it (`agentMenuRow`).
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

/**
 * The listed workspace's members as every people menu lists them, the
 * reader first (`memberRows`), each hanging their card, a choice opening
 * their page; none until the members are read.
 */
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

/** The listed workspace's automations as the Automations page lists them, each hanging its card and opening its page when chosen. */
function automationRows(
  automations: readonly AutomationSummary[],
  workspaceName: string | undefined,
  open: (automationId: string) => void,
): readonly PaletteRow[] {
  return automations.map((automation) => {
    const trigger = automationTriggerText(automation.trigger, automation.repositories ?? []);

    return {
      replayMasked: true,
      // Note that it wears its tile, what fires it and how its last run went, as the Automations page, its chip, and the @ list draw it.
      icon: <ActorMark actor={automationActor(automation)} size={ACTOR_SIZE.INLINE} />,
      label: automation.name,
      // Note that its task's name, which finds it too, is said after what fires it, so a row it found says why.
      detail: automation.taskName === null ? trigger : `${trigger} · ${automation.taskName}`,
      card: <AutomationCard automation={automation} workspaceName={workspaceName} />,
      terms: [automation.name, trigger, automation.taskName].filter((term) => term !== null),
      onChoose: () => open(automation.id),
    };
  });
}

/**
 * The words around where a query's word that the row's title and holder do
 * not hold landed in what the item says, cut on either side, for a row
 * those did not find whole; none where they did, or where nothing else it
 * says holds such a word. Note that the title is never the snippet, since
 * the row already says it.
 */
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

/** What an Inbox item's search reads: its title and its task's name, or its agent's on no task, and else everything it says (`InboxSearch`'s `wordsOf`). */
function inboxWords(
  { holder, item }: InboxListed<InboxAnyHolder>,
  wordsOf: InboxSearch["wordsOf"],
  links: PlainLinkNames,
): RowWords {
  const title = cardTitle(item.title, links);

  return { label: title, terms: [title, holderName(holder)], keywords: wordsOf(item) };
}

/**
 * An Inbox item's row, by its agent's tile and title, beside its task's
 * name and, where its thread rather than those found it, the
 * words that did, the marks its Inbox row wears at its end and its card hung
 * beside it (`inbox-item-parts.tsx`), drawn only once the filter lists it.
 */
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
      // Note that it leads with what it asks, as its chip and the @ list's row do, never its agent's tile, which its holder's words already name.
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

/**
 * The commands that open a place of the window rather than act, which ⌘K
 * says as "Go to" and the place, as it stands mid-sentence, so a place is
 * never read as a verb among the verbs; the menus and the Keyboard
 * shortcuts page go on naming the place alone.
 */
const PLACE_COMMANDS: ReadonlySet<AppCommand> = new Set([
  APP_COMMAND.HOME,
  APP_COMMAND.TASKS,
  APP_COMMAND.INBOX,
  APP_COMMAND.AUTOMATIONS,
  APP_COMMAND.SETTINGS,
  APP_COMMAND.KEYBOARD_SHORTCUTS,
  APP_COMMAND.ADMIN,
]);

/**
 * The commands a chord reaches that act on the open thing, its plan, its
 * selection, or its Inbox item, in the order ⌘K lists them after its Copy
 * link and ahead of the open thing's menu rows; each is offered only while
 * something open takes it.
 */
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

/**
 * The commands a row of the open thing's own offers with its chord
 * (`readMarkRows`, `taskPinRows`, `taskCommandRows`, `runRows`), so no run
 * of commands lists them again: U, but the Inbox's, which only the run
 * lists, P, Version history, and ⌥⌘R, whose row names the action it runs.
 */
const OWN_ROW_COMMANDS: ReadonlySet<AppCommand> = new Set([
  APP_COMMAND.PIN,
  APP_COMMAND.VERSION_HISTORY,
  APP_COMMAND.RUN_ACTION,
]);

/** The open thing's commands as its run lists them: U only while the Inbox stands, whose chosen item no row of its own marks. */
function openThingCommands(inbox: InboxStanding): readonly AppCommand[] {
  return OPEN_THING_COMMANDS.filter((command) => command !== APP_COMMAND.TOGGLE_READ || inbox.open);
}

/** The open thing's Show terminal, listed beside its other Show rows. */
const OPEN_THING_SHOW_COMMANDS: readonly AppCommand[] = [APP_COMMAND.SHOW_TERMINAL];

/** The open thing's command that cannot be undone, which ends its commands as it ends the task's ⋯ menu. */
const OPEN_THING_LAST_COMMANDS: readonly AppCommand[] = [APP_COMMAND.DELETE];

/** Every command the open thing's runs name, which the window's run leaves out. */
const OPEN_THING_ALL: ReadonlySet<AppCommand> = new Set([
  ...OPEN_THING_COMMANDS,
  ...OPEN_THING_SHOW_COMMANDS,
  ...OPEN_THING_LAST_COMMANDS,
  ...OWN_ROW_COMMANDS,
]);

/** The places ⌘K goes to, in the Keyboard shortcuts page's order, which it lists after the open thing's commands. */
const GO_TO_COMMANDS = LISTED_COMMANDS.filter((command) => PLACE_COMMANDS.has(command));

/** The window's own commands, every listed one neither the open thing's nor a place, in the Keyboard shortcuts page's order, which ⌘K lists last. */
const WINDOW_COMMANDS = LISTED_COMMANDS.filter(
  (command) => !PLACE_COMMANDS.has(command) && !OPEN_THING_ALL.has(command),
);

/** What a command is called for the account's experiments, as the menu bar and the Keyboard shortcuts page call it (`shortcutLabel`). */
function commandLabel(command: AppCommand, experiments: ExperimentChoices): string {
  return isKeyedCommand(command) ? shortcutLabel(command, experiments) : appCommandLabel(command);
}

/**
 * What a command's row says: a place as "Go to" it, and else the words its
 * shortcut says for the account's experiments, which its menu item says too
 * (`panelCommandOf`) but where an experiment renames it, as Copy description or
 * transcript is Copy transcript while Descriptions is off.
 */
function actionLabel(command: AppCommand, experiments: ExperimentChoices): string {
  const label = commandLabel(command, experiments);

  return PLACE_COMMANDS.has(command) ? `Go to ${label.toLowerCase()}` : label;
}

/**
 * The commands of `commands` the palette lists and the window offers now,
 * in that order, the palette's own left out, each with its chord, and the
 * glyph its menu item wears where a menu offers it too (`command-items.tsx`).
 * Note that one no menu offers keeps its glyph's room empty, so every name
 * in the group starts at one edge.
 */
function actionRows(
  commands: readonly AppCommand[],
  run: (command: AppCommand) => void,
  experiments: ExperimentChoices,
): readonly PaletteRow[] {
  return commands.flatMap((command) => {
    const listed =
      LISTED_COMMANDS.includes(command) &&
      command !== APP_COMMAND.COMMAND_PALETTE &&
      command !== APP_COMMAND.COPY_LINK &&
      appCommandOffered(command);

    if (!listed) return [];

    const label = actionLabel(command, experiments);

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

/**
 * The places a phone's Search page goes to before anything is typed, as
 * the iOS app's Go to lists them: Automations and Settings, each the
 * window reaches now, by its page's name, running the command its "Go to"
 * row under Commands runs.
 */
function goToRows(
  run: (command: AppCommand) => void,
  experiments: ExperimentChoices,
): readonly PaletteRow[] {
  return Object.values(GO_TO).flatMap((place) =>
    actionRows([GO_TO_COMMAND[place]], run, experiments).map((row) => ({
      ...row,
      icon: GO_TO_GLYPH[place],
      label: GO_TO_TITLE[place],
      terms: [GO_TO_TITLE[place]],
      // Note that a phone has no keys to press, so a place's row draws none.
      command: undefined,
    })),
  );
}

/** The workspace's Managers, as a phone's Search page lists them before anything is typed and the Agents filter lists them first, each in its face and opening its page. */
function managerRows(
  managers: readonly ListedAgent[] | undefined,
  open: (agentId: string) => void,
): readonly PaletteRow[] {
  return (managers ?? []).map((agent) => {
    const label = agent.title ?? MANAGER_WORD;

    return {
      // Note that a Manager wears its face, as its sidebar row does, and the Manager's glyph from a service that names none.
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

/** The agent whose tab the open task's column has chosen; none where it has chosen Overview, a draft, or nothing. */
function tabAgentOf(tab: TasksControl["mainTabs"]["tab"]): string | undefined {
  return tab === undefined || isOverviewTab(tab) || tab.kind !== STRIP_TAB_KIND.AGENT
    ? undefined
    : tab.agent;
}

/**
 * An agent as a phone's Search page lists it under Recent, and the Agents
 * filter after the Managers: its tab's glyph and name, and its task's name
 * beside it, as This task's rows name it. Choosing it opens it where it
 * lives, on its task's tab, or its own page where it has no task.
 */
function listedAgentRow(
  agent: ListedAgent,
  tasks: TasksControl,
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

/** The row that starts a task on what was typed, New task opening with it as the prompt, last on a phone's page; none while nothing is typed. */
function startTaskRows(query: string, start: (prompt: string) => void): readonly PaletteRow[] {
  const label = startTaskLabel(query);

  if (label === undefined) return [];

  return [
    {
      icon: <PlusIcon />,
      label,
      terms: [label],
      replayMasked: true,
      onChoose: () => start(query.trim()),
    },
  ];
}

/** The Inbox as the palette reads it: whether it stands, and the item chosen in it. */
type InboxStanding = Pick<InboxView, "open" | "chosen">;

/**
 * Whether the side panel draws the open plan's own tabs, its fixed kinds and
 * its workers: not while an agent's page holds it, nor while the Inbox does,
 * whose panel is bare and draws neither (`use-tasks-tab.ts`).
 */
function holdsTaskPanel(tasks: TasksControl, inbox: InboxStanding): boolean {
  return tasks.agentView.agentId === undefined && !inbox.open;
}

/**
 * Whether a file or a pull request of the open plan opens in the side panel:
 * wherever it holds the plan's tabs, and over an Inbox item of the open plan,
 * whose panel opens that task's files and draws its pull requests. Over an
 * Inbox with nothing chosen the panel has no task, so neither could be shown.
 */
function opensTaskItems(tasks: TasksControl, inbox: InboxStanding): boolean {
  if (holdsTaskPanel(tasks, inbox)) return true;

  if (tasks.agentView.agentId !== undefined || !inbox.open) return false;
  const { chosen } = inbox;

  return chosen !== undefined && "taskId" in chosen && chosen.taskId === tasks.activeTaskId;
}

/**
 * Copy link to each thing the window can copy a link to now, the most
 * specific first (`links-at-hand.ts`), named by what it is and, where the
 * window holds it, its name; the first wears ⇧⌘C, which copies it.
 */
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

/**
 * The side panel's kinds, listed with the commands as Show comments and the
 * rest, a command's verb before the name its tab wears, each wearing its
 * kind's glyph as its tab does (`tab-look.tsx`) and showing the panel on
 * its tab as the panel's "+" does, over the version history, and only the
 * kinds the "+" offers (`offeredPanelKinds`), so none opens blank; none while
 * the plan is not drawn, since there is no panel to show, nor while an
 * agent's page holds the panel, which is that agent's. No chord reaches
 * them.
 */
function panelTabRows(
  tasks: TasksControl,
  rows: TaskListRows,
  inbox: InboxStanding,
  show: (pick: () => void) => void,
): readonly PaletteRow[] {
  if (tasks.region.kind !== TASK_REGION.READY || !holdsTaskPanel(tasks, inbox)) return [];
  const plan = openPlanStanding(tasks, rows);
  const kinds = offeredPanelKinds(SIDE_PANEL_HOLDER.TASK);

  return kinds.map((tab) => {
    // Note that the row says the kind, Show plan, while its glyph is the Plan tab's, the task's status.
    const { icon } = tabLook({ kind: TAB_KIND.PANEL, tab, plan });
    const label = `Show ${SIDE_PANEL_TAB_KIND[tab].label.toLowerCase()}`;

    const pick = () => {
      tasks.onStandTask();
      tasks.sidePanel.onChoose(tab);
    };

    return { icon, label, terms: [label], onChoose: () => show(pick) };
  });
}

/**
 * Mark as unread for the plan on screen, or Mark as read once it is marked
 * so, as the plan's menus offer it; none while no plan is looked at. Note
 * that a plan Settings or the Inbox covers is offered nothing, because the
 * row does not name the plan, and going back to it opens it, which takes
 * the mark back before it is ever seen. It wears U where U marks the plan
 * open, as it does while no sidebar row has the keyboard, as ⌘K's own field has it.
 */
function readMarkRows(
  tasks: TasksControl,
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

/**
 * Pin task, or Unpin task once it is pinned, for the plan on screen, as its
 * sidebar row's menu offers it: the reader's own pin, through the same mark.
 * None while no plan is looked at.
 */
function taskPinRows(
  tasks: TasksControl,
  rows: TaskListRows,
  pins: Pick<PinWrites, "onMarkTask">,
  reads: ReadMarks,
  choose: (run: () => void) => void,
): readonly PaletteRow[] {
  const task = reads.watched === undefined ? undefined : taskOf(tasks, rows, reads.watched);

  if (task === undefined) return [];
  const pinned = task.pinnedAt !== undefined;
  const item = pinned ? PANEL_COMMAND.UNPIN_TASK : PANEL_COMMAND.PIN_TASK;
  const label = commandWords(item, COMMAND_PLACE.PALETTE);
  const mark = pinned ? TASK_MARK.UNPIN : TASK_MARK.PIN;

  return [
    {
      icon: item.icon,
      label,
      command: item.command,
      terms: [label],
      onChoose: () => choose(() => pins.onMarkTask(task.id, mark)),
    },
  ];
}

/**
 * The plan on screen's own commands, as its ⋯ menu offers them
 * (`task-actions.tsx`'s `taskActionGroups`): Rename where its page offers
 * the door its ⋯ asks, Version history, New sub-task, Add task relation, which
 * opens the head's add menu as S opens the status menu, Remove parent on a
 * task with a parent, Cancel task on a task not already canceled, and
 * Change repository; each runs what its menu item runs, Version history
 * wearing its chord. None while no plan is looked at. Note
 * that Copy link, Mark as read, Pin, Mark done, and Permanently delete are
 * rows of their own.
 */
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
      item: PANEL_COMMAND.NEW_CHILD_TASK,
      run: () => tasks.newTask.onOpenRelated(task.id, TASK_CREATE_RELATION_KIND.SUB_TASK_OF),
    },
    // Add task relation opens the head's add menu on its first kind, whose pinned Relation row switches it.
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
    { item: PANEL_COMMAND.CHANGE_REPOSITORY, run: () => tasks.onChangeRepository(task.id) },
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

/** What a row that takes the task on screen out from under its Manager says. */
const REMOVE_MANAGER = "Remove Manager";

/**
 * The task on screen's Manager, as its Manager chip sets it: Set Manager to
 * each of the workspace's Managers it is not under, by face and title, and
 * Remove Manager where it is under one. Listed only once something is
 * typed, since a workspace may share many Managers, so an empty field lists
 * the task's own commands alone. None while no task is looked at.
 */
function taskManagerRows(
  tasks: TasksControl,
  rows: TaskListRows,
  reads: ReadMarks,
  managers: readonly ListedAgent[] | undefined,
  searched: boolean,
  setStanding: StandingDoor["set"],
  choose: (run: () => void) => void,
): readonly PaletteRow[] {
  const task = reads.watched === undefined ? undefined : taskOf(tasks, rows, reads.watched);

  if (task === undefined || !searched) return [];
  const current = task.manager?.agentId;

  const offered = (managers ?? [])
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

  return current === undefined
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

/**
 * U and P on what is open, while no sidebar row has the keyboard, whose
 * own answer over these (`useFocusedRowKeys`): the plan on screen, marked
 * read or unread and pinned as its menus do. Note that the Inbox's U is its
 * chosen item's (`use-inbox-read-marks.ts`), so nothing here stands while
 * the Inbox does.
 */
function useOpenThingKeys(
  tasks: TasksControl,
  rows: TaskListRows,
  pins: Pick<PinWrites, "onMarkTask">,
  inboxStanding: InboxStanding,
  reads: ReadMarks,
): void {
  const inbox = inboxStanding.open;

  const task =
    inbox || reads.watched === undefined ? undefined : taskOf(tasks, rows, reads.watched);

  const toggleRead =
    task === undefined ? undefined : () => reads.mark(task, !reads.markedUnread(task.id));

  const togglePin =
    task === undefined
      ? undefined
      : () =>
          pins.onMarkTask(task.id, task.pinnedAt === undefined ? TASK_MARK.PIN : TASK_MARK.UNPIN);

  useAppCommand(APP_COMMAND.TOGGLE_READ, toggleRead);
  useAppCommand(APP_COMMAND.PIN, togglePin);
}

/** Every Settings page this platform offers, in the sidebar's order, under its own glyph and name. */
function settingsPageRows(
  capabilities: readonly HostCapability[],
  experiments: ExperimentChoices,
  billing: boolean,
  open: (page: SettingsView) => void,
): readonly PaletteRow[] {
  return SETTINGS_PAGE_LIST.filter((page) =>
    settingsPageShown(page, capabilities, experiments, billing),
  ).map((page) => {
    const { title, icon } = settingsPageOf(page);

    return {
      icon,
      label: title,
      terms: [title],
      keywords: [title, SETTINGS_WORD],
      onChoose: () => open(page),
    };
  });
}

/** Every settings row the pages draw now, as the settings search finds them, beside its page's name. */
function settingRows(
  rows: SettingsSearchInput | undefined,
  land: (page: SettingsView, id: string) => void,
): readonly PaletteRow[] {
  if (rows === undefined) return [];

  return settingsSearchEntries(rows).map((entry) => ({
    icon: <GearIcon />,
    label: entry.label,
    detail: resultPageWord(entry.page),
    detailShown: true,
    terms: [entry.label],
    keywords: entry.haystack,
    onChoose: () => land(entry.page, entry.id),
  }));
}

/**
 * The person whose name explains why the query found a row, its assignee
 * before its creator: the one whose name holds the most words of the query;
 * none where no name holds one, since the row's own words explain it then.
 */
function personFound(row: PaletteRow, tokens: readonly string[]): string | undefined {
  const people = row.people ?? [];

  if (people.length === 0 || tokens.length === 0) return undefined;

  // The name holding the most of the query's words, so a first name two people share never hides the one the whole query names.
  const held = (name: string) =>
    tokens.filter((token) => matchRanges(name, [token]).length > 0).length;

  const named = people.reduce((best, name) => (held(name) > held(best) ? name : best));

  return held(named) > 0 ? named : undefined;
}

/**
 * Where a drawn line other than the row's name is marked: a loose hit's
 * letters where they fell in it, and else wherever the words typed stand
 * in it, since a word tier found each of them whole.
 */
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

/** A row as the dialog draws it, known by its place in the list, its words lit where the query found them. */
function paletteItem(
  row: PaletteRow,
  id: string,
  query: string,
  tokens: readonly string[],
): CommandItem {
  const subject = rowSubject(row);
  const hit = searchHit(subject, query);
  // A task found by its assignee's or its creator's name says the name after its detail, so the match is in sight.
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

  // Note that a task's key stands first at the row's end, as the Tasks list's row sets it, and never leads: a lead on the keyed rows alone pushes their glyph and name right of every row without one.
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
        {/* Spoken, since a palette row is an option, which carries no `aria-keyshortcuts` to say the chord for it. */}
        {row.command === undefined ? null : (
          <Shortcut chord={APP_SHORTCUTS[row.command].chord} spoken />
        )}
        {row.endMark}
      </>
    );

  return {
    id,
    label: <Highlighted text={row.label} ranges={hit?.label ?? []} />,
    // Note that a person's face draws their initial as words, so a masked row's glyph is masked with it.
    icon: row.replayMasked === true ? <ReplayMask>{row.icon}</ReplayMask> : row.icon,
    detail: words,
    hint: end,
    card: row.card,
    replayMasked: row.replayMasked,
    // Note that the palette ranks its own rows, so these words only name the row's card.
    words: row.label,
    onSelect: row.onChoose,
  };
}

/**
 * Scrolls the bar in `band` along its own row until its checked option
 * stands whole in view, and nothing else. Note that the bar's own scroller
 * is moved rather than the option scrolled into view, which would scroll
 * every box around it, the dialog's and the window's among them.
 */
function revealChecked(band: HTMLElement): void {
  const bar = band.querySelector<HTMLElement>('[role="radiogroup"]');
  const checked = bar?.querySelector<HTMLElement>('[aria-checked="true"]');

  if (bar === null || checked === null || checked === undefined) return;
  const start = checked.offsetLeft;
  const end = start + checked.offsetWidth;

  if (start < bar.scrollLeft) bar.scrollLeft = start;
  else if (end > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = end - bar.clientWidth;
}

/**
 * The filters under the field, a radio group the palette drives from the
 * field. Note that it takes no focus, because the caret belongs in the field
 * and Return there opens the row chosen, not a filter; a press chooses one
 * and leaves the caret where it was. A row too wide for a narrow window
 * scrolls sideways, and keeps the filter chosen in view, since no focus
 * moving there would bring it.
 */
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
    // Note that the list changing reveals it too, since a filter gone, as This task is when its task closes, moves the chosen one along the row.
    if (band.current !== null) revealChecked(band.current);
  }, [filter, filters]);

  return (
    <div ref={band}>
      <ReplayUnmask>
        <ChoiceBar
          label="Filter"
          items={filters.map((each) => ({ value: each, label: FILTER_LABEL[each] }))}
          value={filter}
          onChange={onFilter}
          look={CHOICE_BAR_LOOK.FILL}
          size={CHOICE_BAR_SIZE.COMPACT}
          focus={CHOICE_BAR_FOCUS.NONE}
        />
      </ReplayUnmask>
    </div>
  );
}

/** The keys' hints along the foot, each its chords and then its word, which a reader is not read: Return runs a command chosen, and opens anything else. */
function PaletteFooter({ typed, runs }: { typed: boolean; runs: boolean }): React.JSX.Element {
  const hints: FooterHint[] = [
    ...listHints(runs ? RETURN_WORD.RUN : RETURN_WORD.OPEN),
    typed ? FILTER_HINT.TYPED : FILTER_HINT.EMPTY,
  ];

  return (
    <>
      {hints.map((hint) => (
        <span key={hint.label} aria-hidden="true">
          <ReplayUnmask>
            {hint.chords.map((chord, index) => (
              <Fragment key={chord.key.accelerator}>
                {/* Note that bare keys read as one glyph pair, ←→, while chords with a modifier, ⌘[ / ⌘] or Ctrl [ / Ctrl ], need a slash between them, or they run into each other. */}
                {index > 0 && chord.bare !== true ? " / " : null}
                <Shortcut chord={chord} />
              </Fragment>
            ))}{" "}
            {hint.label}
          </ReplayUnmask>
        </span>
      ))}
    </>
  );
}

/**
 * ⌘K's dialog over the rows ranked, holding the row chosen, by its place in
 * the list: the first each time ⌘K opens the palette and as a filter is
 * chosen, then wherever the arrows or the pointer move it. Note that the row
 * chosen is held here rather than by the palette, so moving it draws the
 * dialog again and never ranks a row, which the palette does over every
 * task, Inbox item, and setting it lists. Note too that it draws again only
 * for props that changed, which the palette holds still while it is shut,
 * so the window drawing again leaves the hidden dialog alone.
 */
const PaletteDialog = memo(function PaletteDialog({
  opening,
  filter,
  groups,
  query,
  page,
  ...dialog
}: {
  /** How many times ⌘K has opened the palette, each time choosing the first row again. */
  opening: number;
  filter: PaletteFilter;
  groups: readonly CommandGroup[];
  query: string;
  /** On a phone, the page's head and the places bar along its foot, which it is drawn as rather than a card; none for the card. */
  page: { readonly head: ReactNode; readonly foot: ReactNode } | undefined;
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
>): React.JSX.Element {
  const [selected, setSelected] = useState(FIRST_ROW);
  // Note that a palette closing keeps its row chosen, since it fades out as it stood.
  const [chosenUnder, setChosenUnder] = useState({ opening, filter });

  if (chosenUnder.opening !== opening || chosenUnder.filter !== filter) {
    setChosenUnder({ opening, filter });
    setSelected(FIRST_ROW);
  }

  // Whether the row chosen is a command's, which Return runs rather than opens.
  const runs = groups.some(
    (group) =>
      group.id === PALETTE_FILTER.COMMANDS && group.items.some((item) => item.id === selected),
  );

  return (
    <CommandDialog
      {...dialog}
      label="Command palette"
      replayUnmasked
      // Note that the palette stays drawn, hidden, while shut, so ⌘K only shows it, since its props stand still until it opens.
      keepMounted
      groups={groups}
      filter={COMMAND_FILTER.NONE}
      query={query}
      selected={selected}
      onSelectedChange={setSelected}
      presentation={page === undefined ? COMMAND_PRESENTATION.DIALOG : COMMAND_PRESENTATION.PAGE}
      head={page?.head}
      foot={page === undefined ? <PaletteFooter typed={query !== ""} runs={runs} /> : page.foot}
    />
  );
});

/**
 * The palette, offering ⌘K while `available`: past the sign-in, where there
 * is something to run. A palette standing when that ends is taken down in
 * the render that finds it gone. It opens on All with nothing typed.
 */
export function CommandPalette({
  available,
  tab,
  onTabChange,
  tasks,
  links,
  settings,
}: {
  available: boolean;
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  tasks: TasksControl;
  /** The links the window can copy now, the most specific first, and their copy (`useCopyLink`). */
  links: CopyLink;
  /** What the settings pages draw now, which the Settings rows are; the page a row lands on is shown through `onViewChange`. */
  settings: {
    rows: SettingsSearchInput | undefined;
    /** What the platform offers, which decides the Settings pages listed, whether or not the rows have been read. */
    capabilities: readonly HostCapability[];
    onViewChange: (view: SettingsView, sub?: SettingsSubPage) => void;
  };
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  // Note that a phone draws the palette as its Search tab's page, as the iOS app does, rather than a card over the place it stood on.
  const phone = usePhoneRoom();
  const experiments = useExperimentsIn(tasks.workspace?.id);
  const billing = useBillingShown(tasks.workspace);
  const inboxWaiting = useInboxWaitingTasks();
  // Note that the palette stands outside a task page, so it reads the open task's workspace's members itself, the reader among them, which a starter's face is told from.
  const directory = useWorkspaceDirectory(tasks.workspace);

  if (open && !available) setOpen(false);
  const [filter, setFilter] = useState<PaletteFilter>(PALETTE_FILTER.ALL);
  // Note that This task is offered only while a task is open, as its rows are (`agentRows`), since it would list nothing otherwise.
  const offered = tasks.activeTaskId === undefined ? TASKLESS_FILTERS : PALETTE_FILTERS;
  // Note that an account that turned its Inbox off is offered no Inbox filter, nor its items under All.
  const inboxOn = useInboxOn();
  const filters = inboxOn ? offered : offered.filter((each) => each !== PALETTE_FILTER.INBOX);

  // Note that a filter gone with its task, as This task is when the task closes under the palette, gives way to All.
  if (!filters.includes(filter)) setFilter(PALETTE_FILTER.ALL);
  const [openings, setOpenings] = useState(0);
  const [query, setQuery] = useState("");
  // Each key pressed in the search field is timed to the paint after it, which its ranking of every row is among.
  const keystrokes = useKeystrokeSpans(PANEL_SPAN.KEYSTROKE_COMMAND_PALETTE);
  const queryClient = useQueryClient();
  // Whether the keyboard was in the side panel when ⌘K was pressed, which puts its tab's link first, as ⌥⌘C there would.
  const [fromPanel, setFromPanel] = useState(false);
  const chosen = useRef<(() => void) | undefined>(undefined);
  const shown = useRef(false);
  // The groups as they stood when the palette last stood open, which it fades out with rather than giving way to "No results match".
  const stood = useRef<readonly CommandGroup[]>([]);
  // The menu bar's Back and Forward, a mouse's back button among them, leave the window behind the palette alone.
  useOverlayHold(open);

  useAppCommand(
    APP_COMMAND.COMMAND_PALETTE,
    available
      ? () => {
          setFromPanel(inSidePanel(document.activeElement));
          setFilter(PALETTE_FILTER.ALL);
          setOpenings((count) => count + 1);
          setQuery("");
          // The files are read afresh by the first search of each opening,
          // since the branch they are listed on moves, and a read still out
          // from the last opening is not kept.
          void queryClient.resetQueries({
            queryKey: paletteFilesQueryOptions(tasks.activeTaskId).queryKey,
            exact: true,
          });
          setOpen(true);
        }
      : undefined,
  );

  // Note that what was chosen runs once the palette is gone and focus is
  // back where it was, which the dialog hands back as it closes, because a
  // command that moves focus (Delete's question, the New task dialog's
  // field) would otherwise lose it to the palette's own going.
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

  const choose = useCallback((run: () => void) => {
    chosen.current = run;
    setOpen(false);
  }, []);

  const automationsDoor = useAutomationsDoor(tasks);
  const inboxDoor = useInboxDoor(tasks);
  const inboxStanding = useInboxView(tasks);
  const rows = useTaskListRows(tasks.typedNames);

  const recent = useSearchRecent({
    accountId: tasks.me,
    workspaceId: tasks.workspace?.id,
    taskId: tasks.activeTaskId,
    itemId: inboxStanding.chosen?.itemId,
    agentPageId: tasks.agentView.agentId,
    agentTabId: tabAgentOf(tasks.mainTabs.tab),
  });

  const collections = useTaskListCollections();

  const { placeLeave } = tasks;

  // A task, and an agent's tab, are always opened on the Tasks tab, as a
  // press in the sidebar is.
  const onTasks = useCallback(
    (run: () => void) =>
      choose(() =>
        // A routed place standing, Settings or Admin, is left for what was chosen once its move lands, where that move
        // left it standing (`app.tsx`'s `changeTab`).
        placeLeave.arrive(run, () => onTabChange(PANEL_TAB.TASKS)),
      ),
    [choose, onTabChange, placeLeave],
  );

  // The seek for a setting's row gives itself up once another is asked
  // for or Settings is left, so it never lands on a later visit's page.
  const landing = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (tab !== PANEL_TAB.SETTINGS) landing.current?.();
  }, [tab]);
  useEffect(() => () => landing.current?.(), []);

  const land = (page: SettingsView, id: string) =>
    choose(() => {
      // Choosing a page opens Settings on it, or turns the page of Settings standing; an integration opens its own page.
      settings.onViewChange(page, settingsSubNamed(page, id));
      landing.current?.();
      landing.current = landOnSettingsRow(id);
    });

  const openPage = (page: SettingsView) =>
    choose(() => {
      landing.current?.();
      landing.current = undefined;
      settings.onViewChange(page);
    });

  // Note that the rows are ranked for the words a render behind the field
  // (`sought`), so a key paints in the field at once and the ranking of every
  // row follows in a render of its own, which the next key may cut short. A
  // closed palette seeks nothing, so an opening starts level with its empty field.
  const sought = useDeferredValue(open ? query : "");
  // The words a Return was pressed on before the rows were ranked for them, held until they are.
  const owedReturn = useRef<string | undefined>(undefined);
  useEffect(() => {
    const owed = owedReturn.current;

    if (!open) owedReturn.current = undefined;

    if (!open || owed === undefined || sought !== query) return;
    owedReturn.current = undefined;

    // Note that the Return chooses the row its words rank first, as a Return typed after them would,
    // whatever was highlighted before; and none where the words changed again before they were ranked.
    if (owed !== query) return;
    const items = stood.current.flatMap((group) => group.items);
    items.find((item) => item.disabled !== true)?.onSelect();
  }, [open, sought, query]);

  // Note that no key pressed in the palette goes on to the window, which the
  // dialog sees to, because the window's Escape would step back from the page
  // behind the palette and a window chord would change it. Escape itself
  // is the dialog's, which closes the palette alone.
  const keyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      // Note that a Return the rows have not caught up with waits for them, so it never chooses a row the earlier words ranked.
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
      // The menu bar's Back and Forward are held off too, since the palette
      // claims their chords for its filters while it stands.
      event.preventDefault();

      if (pressed === APP_COMMAND.COMMAND_PALETTE) setOpen(false);
      else setFilter(steppedFilter(filters, filter, pressed === APP_COMMAND.BACK ? -1 : 1));
    },
    [sought, query, filter, filters],
  );

  const tokens = searchTokens(sought);
  // Note that a phone's page lists what was opened last, the Managers, and Go to before anything is typed, as the iOS app's Search tab does, rather than each kind's first few.
  const pageEmpty = phone && filter === PALETTE_FILTER.ALL && tokens.length === 0;
  // The listed workspace's members, read once for it, name a task's assignee by face.
  const membersRead = useQuery(workspaceMembersQuery(tasks.workspace?.id));
  const { mutate: retryMembers } = useMutation(workspaceMembersRetryMutation());
  const members = membersRead.data?.members;

  // Note that the tasks' rows are built once for what they say rather than on every render, and
  // only while a filter that lists them stands open, because a key, an arrow, or the pointer
  // moving ranks or lights them again but changes none of them, and an account may hold thousands.
  const tasksShown =
    open && tasks.signedIn && (filter === PALETTE_FILTER.ALL || filter === PALETTE_FILTER.TASKS);

  // Note that every task is read only while the rows are, because the palette stands drawn while shut and a task's change would draw it.
  const everyTask = useNamedTasksAtRest(
    tasks.typedNames,
    NAMED_ORDER.STARTED,
    undefined,
    tasksShown,
  );

  // Note that who made each task is read only while the rows are, for the same reason.
  const originOf = useTaskOrigin(tasksShown);

  // Note that the tasks the list holds not are asked of the service as typing pauses, and again once the list is first read, and join the list the rows below are built from.
  useServiceTaskSearch(sought, tasksShown && tasks.listRead);

  const taskList = useMemo(
    () =>
      tasksShown
        ? taskRows(
            tasks,
            everyTask,
            members,
            // Note that a task jumped to goes back to work on it, as a sidebar row does (`onResume`).
            (id) => onTasks(() => tasks.onResume(id)),
            (taskId, agentId) => onTasks(() => tasks.onShowAgent(taskId, agentId)),
            originOf,
          )
        : [],
    [tasksShown, tasks, everyTask, members, onTasks, originOf],
  );

  const reads = useReadMarks();

  const renameOffer = useTaskRenameOffer();
  const relationWrites = useTaskRelationWrites();
  const pins = usePinWrites(tasks.typedNamesNow);
  const standing = useStandingWrites(tasks.typedNamesNow);
  const standingDoor = useStandingDoor(tasks);
  useOpenThingKeys(tasks, rows, pins, inboxStanding, reads);
  // Note that a phone's page ranks a filter's worth under All too, so a kind cut to its best few knows to offer Show all.
  const limit = filter === PALETTE_FILTER.ALL && !phone ? KIND_ROWS.ALL : KIND_ROWS.FILTERED;
  // The task's terminals and Browser tabs are offered as the panel's "+" offers them, through its own doors.
  const openTerminal = useOpenTerminal(tasks.sidePanel, noFocusMove);
  const openLocal = useOpenTerminalTab(TERMINAL_KIND.LOCAL, tasks.sidePanel, noFocusMove);
  // Note that the task's Pull request rows hang their pull request's people, as their tabs read them.
  const taskPullRequests = useTaskPullRequests(tasks.activeTaskId ?? "");
  // Note that the open task's agents' rows are read only while the palette stands open, so a step of their turns draws nothing of it shut.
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

  // The run actions of the agent the open task's column shows (`runRows`).
  const showShell = useShowShellTab(tasks.sidePanel, noFocusMove);

  const terminalsRun =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.TERMINALS) }).data ===
    true;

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
    onNewTerminal:
      useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.TERMINALS) }).data ===
      true
        ? (agentId) => openTerminal(agentId, TERMINAL_ASK.NEW)
        : undefined,
    onNewLocal:
      useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.LOCAL_TERMINALS) })
        .data === true
        ? (agentId) => openLocal(agentId, true)
        : undefined,
  };

  const taskId = tasks.activeTaskId;
  const repository = (taskId === undefined ? undefined : rows.task(taskId))?.repository ?? null;

  // Note that a task's files are searched only while its panel is the one standing, which an agent's page holds otherwise.
  const filesOpen =
    opensTaskItems(tasks, inboxStanding) && taskId !== undefined && repository !== null;

  const filesAsked = open && filesOpen && (filter === PALETTE_FILTER.FILES || tokens.length > 0);

  // Note that the Inbox is read the first time it is searched, on the Files filter's terms.
  const inboxAsked =
    open &&
    tasks.signedIn &&
    (filter === PALETTE_FILTER.INBOX || tokens.length > 0 || (pageEmpty && inboxOn));

  const inboxSearch = useInboxSearch(tasks, inboxAsked, sought);
  const linkNames = usePlainLinkNames();

  // Note that each Inbox item's words are read once for the items pushed rather than on every key.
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

  // Note that the automations are held the first time they are searched, on the Inbox's terms.
  const automationsAsked =
    open && tasks.signedIn && (filter === PALETTE_FILTER.AUTOMATIONS || tokens.length > 0);

  const automations = useAutomations(automationsAsked ? tasks.workspace?.id : undefined);
  const now = useMinute();

  // Note that the workspace's Managers and agents are held the first time they are searched, on the Inbox's terms.
  const agentsAsked =
    open && tasks.signedIn && (filter === PALETTE_FILTER.AGENTS || tokens.length > 0);

  // Note that a phone's page lists the workspace's Managers before anything is typed, and the Agents filter lists them.
  const { managers } = useWorkspaceManagers(
    tasks.workspace?.id,
    tasks.signedIn && open && (pageEmpty || agentsAsked),
    tasks.agentsCarried,
  );

  // Note that the agents are those the window's task list already carries, so the palette asks the service for none.
  const workspaceAgents = useUnarchivedAgents(
    agentsAsked && tasks.agentsCarried ? tasks.workspace?.id : undefined,
  );

  // Note that the agents past the Managers are ordered once for what the list carries rather than on every key, since a workspace may hold hundreds.
  const listedAgents = useMemo(
    () =>
      (workspaceAgents ?? [])
        .filter((agent) => agent.kind !== AGENT_KIND.MANAGER)
        .toSorted((a, b) => agentLastMovedAt(b) - agentLastMovedAt(a)),
    [workspaceAgents],
  );

  const drafts = useDraftWriter();

  // Note that a task started on what was typed opens New task with the words as its prompt, written to its draft first.
  const startTask = (prompt: string) =>
    choose(() => {
      drafts.update(
        { kind: DRAFT_PLACE.NEW_TASK, workspaceId: tasks.newTask.workspaceId ?? null },
        (was) => ({ ...was, text: prompt }),
      );
      // Note that it runs the window's New task, which leaves Settings first where Settings holds the window.
      runAppCommand(APP_COMMAND.NEW_TASK);
    });

  // Note that the repository is read the first time its files are searched
  // rather than as the palette opens, because most of its uses never ask
  // for a file, and kept for the opening while the task stays the same.
  const filesQuery = useQuery({ ...paletteFilesQueryOptions(taskId), enabled: filesAsked });
  const held = filesOpen ? filesHeld(filesQuery) : undefined;
  const retryFiles = () => void filesQuery.refetch();

  const paths = held?.read === FILES_READ.LISTED ? held.paths : undefined;
  const fileQuery = filter === PALETTE_FILTER.FILES || tokens.length > 0 ? sought : undefined;
  const blankFiles = fileQuery !== undefined && searchTokens(fileQuery).length === 0;

  // Ranked once a query or the listing changes, not on every render, since
  // a repository may list tens of thousands of paths.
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

  // Note that with nothing typed the files open in the strip lead, since they are the likeliest sought.
  const matchedPaths =
    paths === undefined || listedPaths === undefined
      ? rankedPaths
      : leadingPaths(paths, listedPaths, filesAtHand(tasks.sidePanel, taskId), limit);

  const byRow = (row: PaletteRow) => rowScore(row, sought);
  const runCommand = (command: AppCommand) => choose(() => runAppCommand(command));

  // The tasks and the Inbox's items, ranked before they are drawn (`UndrawnRow`).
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

  // Every other kind's rows in tiers, built only for the filter shown and only
  // while open: every row a tier matches ranks above the next tier's.
  const tiersOf = {
    [PALETTE_FILTER.THIS_TASK]: () => [
      [
        ...agentRows(
          tasks,
          taskAgents,
          rows,
          inboxWaiting,
          inboxStanding,
          inboxOn,
          offerDoors,
          onTasks,
          changes,
          directory,
        ),
        ...runRows(runOffer, tasks, rows, onTasks),
      ],
    ],
    // Note that the Managers are a tier of their own, so every one found ranks above the agents found.
    [PALETTE_FILTER.AGENTS]: () =>
      agentsAsked
        ? [
            managerRows(managers, (agentId) => onTasks(() => tasks.agentView.onOpen(agentId))),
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
        (automationId) =>
          onTasks(() => automationsDoor.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId })),
      ),
    ],
    // Note that a command is found by its letters in order too, as a path is, since a command's name is typed by its first letters.
    // Note that the commands are one tier, so a query ranks them all alike, and their order
    // is what an empty field lists and what breaks a tie: the open thing's, then Go to, then the window's.
    [PALETTE_FILTER.COMMANDS]: () => [
      [
        ...copyLinkRows(links.linksAt(fromPanel), (held) => choose(() => links.copy(held))),
        ...actionRows(openThingCommands(inboxStanding), runCommand, experiments),
        ...readMarkRows(tasks, reads, choose),
        ...taskPinRows(tasks, rows, pins, reads, choose),
        ...taskCommandRows(tasks, rows, relationWrites, standing, reads, renameOffer, choose),
        ...taskManagerRows(
          tasks,
          rows,
          reads,
          managers,
          tokens.length > 0,
          standingDoor.set,
          choose,
        ),
        ...panelTabRows(tasks, rows, inboxStanding, onTasks),
        ...actionRows(OPEN_THING_SHOW_COMMANDS, runCommand, experiments),
        ...actionRows(OPEN_THING_LAST_COMMANDS, runCommand, experiments),
        ...actionRows(GO_TO_COMMANDS, runCommand, experiments),
        ...actionRows(WINDOW_COMMANDS, runCommand, experiments),
      ].map((row) => ({ ...row, loose: true })),
    ],
    [PALETTE_FILTER.SETTINGS]: () => [
      settingsPageRows(settings.capabilities, experiments, billing, openPage),
      settingRows(settings.rows, land),
    ],
  } as const satisfies Record<
    Exclude<PaletteKind, keyof typeof undrawnOf | typeof PALETTE_FILTER.FILES>,
    () => readonly (readonly PaletteRow[])[]
  >;

  // Note that a file found opens through the panel's one door for a file
  // named in place: the tab it has, as it stands, or a new one at the strip's end.
  const openFile = (path: string) =>
    onTasks(() => {
      tasks.onStandTask();
      tasks.sidePanel.onOpenFile({ path });
    });

  const rowsFor = (kind: PaletteKind): readonly PaletteRow[] => {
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

  // Each kind's word for its rows' absence: still reading, refused, or a line of its own.
  const noticeOf = {
    [PALETTE_FILTER.TASKS]: () => tasksNotice(tasks),
    [PALETTE_FILTER.THIS_TASK]: () => undefined,
    // Note that the agents are the task list's, so their filter says the list is still read, or failed, as Tasks does; under All, Tasks already says it.
    [PALETTE_FILTER.AGENTS]: () =>
      filter === PALETTE_FILTER.AGENTS ? tasksNotice(tasks) : undefined,
    [PALETTE_FILTER.INBOX]: () => (inboxAsked ? inboxNotice(inboxSearch) : undefined),
    [PALETTE_FILTER.PEOPLE]: () =>
      peopleNotice(tasks, membersRead, () => {
        const workspaceId = tasks.workspace?.id;

        if (workspaceId !== undefined) retryMembers({ workspaceId });
      }),
    [PALETTE_FILTER.AUTOMATIONS]: () =>
      automationsAsked ? automationsNotice(tasks, automations) : undefined,
    [PALETTE_FILTER.FILES]: () =>
      fileQuery === undefined ? undefined : filesNotice(filesOpen, held, retryFiles),
    [PALETTE_FILTER.COMMANDS]: () => undefined,
    [PALETTE_FILTER.SETTINGS]: () => undefined,
  } as const satisfies Record<PaletteKind, () => PaletteNotice | undefined>;

  // Note that each kind's notice stands in its own group, beside the rows other kinds matched,
  // so a source that failed or is still reading is never taken for no match; under All a
  // line of a kind's own (no repository open) stays out, since that kind is simply not searched.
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

  // A kind's notice after its rows, or, under Files, that the listing searched was cut short.
  const noteOf = (section: PaletteSection): ReactNode =>
    section.notice !== undefined ? (
      <ReplayUnmask>
        <NoticeLine notice={section.notice} />
      </ReplayUnmask>
    ) : cut && section.kind === PALETTE_FILTER.FILES ? (
      <ReplayUnmask>{TRUNCATED_LINE}</ReplayUnmask>
    ) : undefined;

  // What a phone's page lists before anything is typed: what was opened last, newest first, with Clear; the Managers; and Go to.
  const pageGroups = () => {
    const tasksById = new Map(undrawnOf[PALETTE_FILTER.TASKS]().map((row) => [row.id, row]));
    const inboxById = new Map(undrawnOf[PALETTE_FILTER.INBOX]().map((row) => [row.id, row]));

    // Note that an agent is found among the listed tasks' agents, and a Manager, which has no task, among the Managers.
    const recentShown = recentRows<UndrawnRow, UndrawnRow, ListedAgent>(
      recent.kept,
      tasks.workspace?.id,
      {
        task: (id) => tasksById.get(id),
        // Note that an account that turned its Inbox off is listed no thread it opened before, as no search lists one.
        thread: (id) => (inboxOn ? inboxById.get(id) : undefined),
        // Note that a Manager is found only among the Managers listed, so one is listed under Recent only while its experiment is on.
        agent: (id) => {
          const listed = collections.agents.get(id);

          return listed === undefined || listed.kind === AGENT_KIND.MANAGER
            ? managers?.find((manager) => manager.id === id)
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
        label: GO_TO_WORDS.MANAGERS,
        rows: managerRows(managers, (agentId) => onTasks(() => tasks.agentView.onOpen(agentId))),
      },
      { id: PAGE_GROUP.GO_TO, label: GO_TO_WORDS.TITLE, rows: goToRows(runCommand, experiments) },
    ];
  };

  // Each kind's rows: under All on a phone its best few, its heading ending in Show all, which chooses its filter, where it found more.
  const kindSection = (section: PaletteSection) => {
    const cut = phone && filter === PALETTE_FILTER.ALL && section.rows.length > KIND_ROWS.ALL;
    const label = FILTER_LABEL[section.kind];

    return {
      id: section.kind,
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

  // Every kind's rows ranked for the words sought, each group's items placed after the last.
  const rank = (): readonly CommandGroup[] => {
    const sections = pageEmpty
      ? pageGroups()
      : [
          ...kinds
            .map((kind) => ({ kind, rows: rowsFor(kind), notice: noticeFor(kind) }))
            .filter((section) => section.rows.length > 0 || section.notice !== undefined)
            .map(kindSection),
          // Note that a phone's page ends in the row that starts a task on what was typed, as the iOS app's does.
          ...(phone
            ? [{ id: PAGE_GROUP.START, label: undefined, rows: startTaskRows(sought, startTask) }]
            : []),
        ];

    let place = 0;

    const items = (rows: readonly PaletteRow[]): CommandItem[] =>
      rows.map((row) => {
        place += 1;

        return paletteItem(row, String(place), sought, tokens);
      });

    return sections
      .map(({ rows, ...section }) => ({ ...section, items: items(rows) }))
      .filter((group) => group.items.length > 0 || ("note" in group && group.note !== undefined));
  };

  // The render a key paints the field in draws the ranking already standing, and only the
  // render the words sought catch up in ranks them, so no key waits on the ranking.
  if (open) stood.current = sought === query ? rank() : stood.current;

  const band = useMemo(
    () => <PaletteFilters filters={filters} filter={filter} onFilter={setFilter} />,
    [filters, filter],
  );

  return (
    <>
      <PaletteDialog
        open={open}
        page={
          phone
            ? {
                head: (
                  <PhoneHead
                    place="search"
                    start={null}
                    title={SEARCH_TITLE}
                    titleReplayUnmasked
                    end={null}
                  />
                ),
                foot: <MobileBar tasks={tasks} leave={() => setOpen(false)} searching />,
              }
            : undefined
        }
        opening={openings}
        onOpenChange={setOpen}
        placeholder={filterPlaceholder(filter)}
        groups={stood.current}
        filter={filter}
        query={query}
        onQueryChange={setQuery}
        // Note that a listing cut short is said where nothing matches too, since what was sought may lie past the cut.
        empty={cut ? `${NOTHING_MATCHES}. ${TRUNCATED_LINE}` : NOTHING_MATCHES}
        band={band}
        onKeyDown={keyDown}
        inputRef={keystrokes}
      />
      {standing.dialog}
      {standingDoor.dialog}
    </>
  );
}
