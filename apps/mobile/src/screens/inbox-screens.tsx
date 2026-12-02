// inbox-screens.tsx -- the Inbox's list and its thread: the Stack's two screens in a compact window, one split view in a regular one.

import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_KIND, PRODUCT_SURFACE } from "@repo/features/analytics";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { ImageDimensions } from "@repo/features/image-signature";
import { NEWER_APP_ASK, RESOLVE } from "@repo/features/inbox-ask-words";
import { inboxAttachmentOf, inboxPictureDestination } from "@repo/features/inbox-attachment-link";
import {
  type InboxFields,
  inboxDigestThread,
  inboxRowOf,
  type InboxRow as ListedRow,
} from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import { FEED_ENTRY, FEED_LIST, type FeedList } from "@repo/features/inbox-feed-model";
import {
  EVERYONES,
  holderName,
  holderRepository,
  holderTask,
  holderWorkspaceId,
  INBOX_MEDIA,
  INBOX_NOT_READ,
  INBOX_READ_MARK,
  INBOX_RUN_LABEL,
  INBOX_SCOPES,
  INBOX_SETTLED_STANDING,
  INBOX_SHOW,
  INBOX_SHOW_EMPTY,
  INBOX_SHOW_LABEL,
  INBOX_VIEW_WORDS,
  INBOX_WHOSE,
  type InboxAnyHolder,
  type InboxCounts,
  type InboxDecideAsk,
  type InboxListed,
  type InboxPinnedRun,
  type InboxShow,
  type InboxWhose,
  inboxActivity,
  inboxMemberName,
  inboxScopeInstead,
  inboxSettledStanding,
  inboxThreadEventsShown,
  inboxThreadMessages,
  isDone,
  isUnread,
  knownAsk,
  MARK_ALL_READ,
  MINE,
  narrowedByWhose,
  READING_INBOX,
  READING_OLDER_INBOX,
  SEARCH_INBOX,
  SEARCHING_OLDER_INBOX,
} from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import {
  inboxAnsweredAsks,
  inboxAnsweredMarks,
  inboxHeldAsks,
} from "@repo/features/inbox-settled-asks";
import {
  INBOX_BOUNDS,
  INBOX_STATUS,
  type InboxItem,
  inboxWaitsOn,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { threadActivity } from "@repo/features/ios-system-activity";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { managerAskMessage } from "@repo/features/manager-chat-ask";
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { cardTitle } from "@repo/features/plain-words";
import { READ_MARK } from "@repo/features/read-mark";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import type { TaskSummary } from "@repo/features/task-wire";
import {
  NO_RESULTS_HINT,
  noResultsForWords,
  noSelectionWords,
  PATH_OPENS,
  readingWords,
  SELECTION_WORDS,
  selectedWords,
  TERM,
} from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { INBOX_FEED, type InboxFeed, selectWorkspaces } from "@repo/host/app-state-reads";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  ActivityRow,
  agentLead,
  BAR_TITLE,
  type BarAction,
  type BarFootItem,
  type BarMenu,
  BUTTON_LOOK,
  CHIP_MARK,
  EmptyState,
  GLYPH,
  GlassDock,
  glyphIcon,
  glyphSymbol,
  isBarMenu,
  LIST_LOOK,
  ListColumn,
  type ListLook,
  type ListScopes,
  ListSection,
  LOADING_ROW_LOOK,
  LoadingRow,
  type MarkdownVideo,
  menuWithout,
  NewerAskCard,
  NoSelection,
  PATH_PART,
  type PictureRef,
  previewMessages,
  ROW_ACTION_TONE,
  type RowChoosing,
  RowForEach,
  RowList,
  type RowSubmenu,
  SCOPE_LOOK,
  type Scope,
  type ScopeLook,
  Screen,
  StackSubtitle,
  type ThreadMessage,
  ThreadPage,
  taskLead,
  threadPreview,
  useChipMarkOf,
  useColors,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Equal, Struct } from "effect";
import { Stack, useIsFocused, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import {
  type ComponentProps,
  createContext,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useShownAgent } from "../agents/use-agent.js";
import { useAppReadyCount } from "../app-ready.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useInboxChoosing } from "../inbox/inbox-choosing.js";
import {
  type FeedListChoice,
  type InboxPinnedFirst,
  type InboxScope,
  type InboxWhoseChoice,
  useFeedList,
  useInboxPinnedFirst,
  useInboxRunFolds,
  useInboxScope,
  useInboxWhose,
} from "../inbox/inbox-view-choices.js";
import {
  carriedSize,
  messageFiles,
  messagesMedia,
  useOpenOptionPage,
  useOpenThreadOnWeb,
} from "../inbox/message-files.js";
import { useRowLinkNames, useTitleLinkNames } from "../inbox/preview-link-names.js";
import {
  type InboxThreadHeld,
  useInboxActs,
  useInboxListing,
  useInboxThread,
  useReadOnOpen,
  useStandFrontSteps,
  useThreadMedia,
} from "../inbox/use-inbox.js";
import { THREADS_READ, useInboxFeed, useInboxFeedOn } from "../inbox/use-inbox-feed.js";
import type { InboxOlderPages } from "../inbox/use-inbox-older-pages.js";
import { threadRootOf, useManagerThreads } from "../inbox/use-manager-threads.js";
import {
  pendingThreadFile,
  useThreadAnswer,
  useUndeliveredShown,
} from "../inbox/use-thread-answer.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import { useKeeping } from "../keeping.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { NotificationAsk } from "../notification-ask.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { useOpenLink } from "../open-link.js";
import { useFeedPagesLead } from "../place-standing.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { TAB_ROOT_SEARCH, useListSearchField } from "../search-field.js";
import { SettingsBarButton } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { releaseSplashForLanding } from "../splash.js";
import { TabColumns, useShowSidebarAct } from "../split-columns.js";
import {
  SPLIT_TAB,
  STAYS_PAGE,
  useHandToSplit,
  usePickInPlace,
  useSplitPicked,
  useSplitSelection,
} from "../split-route.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { StackColumnBar } from "../stack-column-bar.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useLinkStandings } from "../tasks/use-link-standings.js";
import { PicturesProvider } from "../use-pictures.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import {
  COMPOSE_FLOATS,
  NewTaskFloats,
  useComposeAction,
  useDetailColumnBar,
  useListColumn,
  useSplitBuild,
} from "./app-sidebar.js";
import {
  answeredParts,
  HeldAskCard,
  NO_THREAD_ACTS,
  type OptionMediaDoors,
  openAskMedia,
  ThreadComposer,
  threadActs,
  threadMenu,
  undeliveredOf,
} from "./inbox-ask.js";
import { clearDue, dueItemIds, InboxFeedList } from "./inbox-feed.js";
import { useRemind } from "./inbox-remind.js";

/** A Manager chat thread's route, on any tab's stack, by the Manager's id and the thread's root. */
const MANAGER_THREAD_ROUTE = "/tasks/agent/[id]/thread/[root]";

/** The Inbox's name, Activity, at its head and on its back button, as its tab and its sidebar place name it. */
const INBOX_TITLE = "Activity";

/** What Activity says while the account's feed of its threads is first read, in the tab's own word where the panel's says "inbox". */
const READING_ACTIVITY = `${readingWords("your activity")}…`;

/** What Activity says where a read of its threads did not answer, in the tab's own word where the panel's says "inbox". */
const ACTIVITY_NOT_READ = "Activity could not be read.";

/** What Activity's search is named and says before anything is typed, in the tab's own word where the panel's says "inbox". */
const SEARCH_ACTIVITY = "Search activity";

/** The words a list of threads says while it reads, where a read failed, and in its search: Activity's in the tab, and the panel's own on an agent's own Inbox, which is pushed over the agent rather than standing in the tab. */
const LIST_WORDS = {
  ACTIVITY: {
    reading: READING_ACTIVITY,
    notRead: ACTIVITY_NOT_READ,
    search: SEARCH_ACTIVITY,
    glyph: GLYPH.ACTIVITY,
  },
  AGENT_INBOX: {
    reading: READING_INBOX,
    notRead: INBOX_NOT_READ,
    search: SEARCH_INBOX,
    glyph: GLYPH.INBOX,
  },
} as const;

type ListWords = (typeof LIST_WORDS)[keyof typeof LIST_WORDS];

/** What an agent's own Inbox is named under the agent's name in its bar, as the panel's agent page names its tab. */
const AGENT_INBOX_WORDS = "Inbox";

/** The act under a read that failed, as the app's other failures say it, rather than the panel's Retry. */
const TRY_AGAIN = "Try again";

/** What a pushed thread's screen says where the feed, once read, holds no such thread, such as one a link names that was deleted. */
const THREAD_NOT_FOUND = "This thread isn't in your inbox";

/** What Activity's scope control is heard as by VoiceOver, before the scope chosen. */
const SCOPE_LABEL = "Show";

/** The bar's menu of the Inbox's other acts, a round glass ⋯ as iOS draws a toolbar's menu. */
const MORE = { label: "More", symbol: GLYPH.MORE } as const;

/** What ends Select mode, as the system's own Done does. */
const SELECT_DONE = "Done";

/** What a dimmed bar act does when pressed, which the system never lets happen. */
const doNothing = (): void => undefined;

/** What a video or a sound clip the words draw in place is heard as, where the words give it no alt. */
const PLAYED_LABEL = {
  [INBOX_MEDIA.VIDEO]: "Video",
  [INBOX_MEDIA.AUDIO]: "Sound clip",
} as const;

/** The panel's pager words, said by VoiceOver for an open thread's arrows. */
const STEP_WORDS = {
  PREVIOUS: APP_SHORTCUTS[APP_COMMAND.PREVIOUS_INBOX_ITEM].label,
  NEXT: APP_SHORTCUTS[APP_COMMAND.NEXT_INBOX_ITEM].label,
} as const;

/**
 * The order of rows handed to a thread about to open, by its id: the compact
 * list's rows as they stood when one was opened, its scope and its search
 * among them, or the order an arrow stepped from, so an open thread's arrows
 * step through what the reader was looking at, as the panel's K and J step
 * through the list held on screen. Note that each thread takes its own order
 * as it opens and keeps it, so a thread opened over another, such as from a
 * link in it, never moves the one under it; a thread handed none, such as one
 * a notification opened, steps through the kept scope's live rows instead.
 */
const handedOrders = new Map<string, readonly string[]>();

/** What an agent is called where the task list does not hold it, as the panel's tab names one it cannot find. */
const UNLISTED_AGENT = "Agent";

/** The thread's messages carrying an ask of a type this build does not know, by id, each of which says to answer it in a newer app, as the panel's card on the message does. */
function newerAskMessages(item: InboxItem): ReadonlySet<string> {
  const newer = (item.thread ?? []).filter((each) => each.ask !== undefined && !knownAsk(each.ask));

  return new Set(newer.map((each) => each.id));
}

type InboxRowsProps = {
  readonly look: ListLook;
  /** The rows drawn, in one run where `runs` is none. */
  readonly listed: readonly InboxListed<InboxAnyHolder>[];
  /** Pinned and Everything else, each under its heading, where the pinned tasks' threads stand first (`inboxPinnedRuns`). */
  readonly runs: readonly InboxPinnedRun<InboxAnyHolder>[] | undefined;
  readonly readerId: string | undefined;
  readonly selected?: string | undefined;
  readonly onSelect: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onMark: (item: ListedRow, unread: boolean) => void;
  readonly remindMenu: (item: InboxFields) => RowSubmenu;
  readonly onResolve: (item: InboxFields) => void;
  /** The list's Select mode, while it stands in one. */
  readonly choosing?: RowChoosing | undefined;
  /** Activity's scopes, standing as the list's first row (`scopeSegments`). */
  readonly scopes?: ListScopes | undefined;
  /** What stands over the list while it lists no thread: why, and the way on. */
  readonly empty?: ReactNode | undefined;
  /** Starts Select mode with the threads the system ticked at once, such as by a two-finger drag. */
  readonly onChooseStart: (ids: readonly string[]) => void;
  /** The paging of the account's older items, which the list's last row tells as it comes and goes, a spinner standing under the rows while a page is read; none where All is not shown. */
  readonly olderPages?: InboxOlderPages | undefined;
};

/**
 * The Inbox's rows, each as the panel's row: the task's ring and name, the
 * thread's title, and the line of what it asks led by its glyph, with the
 * teammate it waits on before the time, or when its reminder comes back in
 * the time's place; a swipe from the leading edge marks it read or unread, a
 * swipe from the trailing edge resolves it or opens Remind me's times, and a long
 * press lifts its preview over the same acts. Where a pinned task's thread is
 * listed, the rows stand in the panel's runs, Pinned then Everything else,
 * each folding under its header and count (`InboxRunSections`).
 */
function InboxRows({
  look,
  listed,
  runs,
  readerId,
  selected,
  onSelect,
  onRefresh,
  onMark,
  remindMenu,
  onResolve,
  choosing,
  scopes,
  empty,
  onChooseStart,
  olderPages,
}: InboxRowsProps) {
  // The members' pictures, read once for every row rather than once a row.
  const pictureOf = useMemberPictures();
  const onAtEnd = olderPages?.onAtEnd;

  return (
    <RowList
      look={look}
      selected={selected}
      onSelect={onSelect}
      onRefresh={onRefresh}
      choosing={choosing}
      lead={<NotificationAsk />}
      scopes={scopes}
      empty={empty}
      onChooseStart={onChooseStart}
      holdsRows
    >
      {runs === undefined ? (
        <InboxItemRows
          listed={listed}
          readerId={readerId}
          pictureOf={pictureOf}
          onMark={onMark}
          remindMenu={remindMenu}
          onResolve={onResolve}
          onAtEnd={onAtEnd}
        />
      ) : (
        <InboxRunSections
          runs={runs}
          readerId={readerId}
          pictureOf={pictureOf}
          onMark={onMark}
          remindMenu={remindMenu}
          onResolve={onResolve}
          onAtEnd={onAtEnd}
        />
      )}
      {/* Note that the spinner stands only under rows, since a list with none stands its empty state, which says it reads. */}
      {olderPages?.reading === true && listed.length > 0 ? (
        <LoadingRow words={READING_OLDER_INBOX} look={LOADING_ROW_LOOK.LIST_END} />
      ) : null}
    </RowList>
  );
}

/**
 * The Inbox's runs where the pinned tasks' threads stand first, as the
 * panel's Inbox stands them: Pinned, then Everything else, each a section
 * under its header and how many threads it holds, folding in place on a
 * press of its header, the folds kept across launches (`useInboxRunFolds`).
 */
function InboxRunSections({
  runs,
  onAtEnd,
  ...acts
}: InboxRowActs & {
  readonly runs: readonly InboxPinnedRun<InboxAnyHolder>[];
  /** Told whether the last run's last row stands on the screen, as All reads its older items there; none where nothing reads past the rows. */
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  const { onFold } = useInboxRunFolds();
  // Note that the list's end is the last run that draws rows, since a folded run draws none, so Everything else folded leaves Pinned's last row to read on.
  const last = runs.findLastIndex(({ items }) => items.length > 0);

  return runs.map(({ run, items, count, folded }, at) => (
    <ListSection
      key={run}
      title={INBOX_RUN_LABEL[run]}
      count={count}
      foldable
      folded={folded}
      onFold={(shut) => onFold(run, shut)}
    >
      <InboxItemRows listed={items} onAtEnd={at === last ? onAtEnd : undefined} {...acts} />
    </ListSection>
  ));
}

/**
 * The thread a row draws: its item, and of the task holding it only what the
 * row says (its id and workspace for the link, its name and status for the
 * line under who did what). Note that the row takes them one by one rather
 * than the task, because a task read or moved anew, such as by the read an
 * opened task sends, is a new object, which drew every row of the task again
 * for words that stood as they were.
 */
type InboxRowThread = {
  readonly item: ListedRow;
  /** What holds it, which a decide answered on the row sends its reply under; compared by the task or agent it names alone (`sameHolder`), since that is all the answer reads of it. */
  readonly holder: InboxAnyHolder;
  /** Its task, which its link names; none for a thread on no task, a Manager's, whose link names the thread alone. */
  readonly taskId: string | undefined;
  readonly workspaceId: TaskSummary["workspaceId"];
  /** What holds it: its task's name, or its agent's. */
  readonly taskName: string;
  /** Its task's status, whose ring leads the name; none for an agent. */
  readonly taskStatus: TaskSummary["status"] | undefined;
  /** The face of the Manager it stands under, on no task, which its agent's face wears; none for a task's, or another agent's. */
  readonly managerFace: ManagerFace | undefined;
};

type InboxRowActs = {
  readonly readerId: string | undefined;
  /** Each member's picture by their id, read once by the list the row stands in. */
  readonly pictureOf: PictureOf;
  readonly onMark: (item: ListedRow, unread: boolean) => void;
  /** Remind me's times on the thread, a menu a swipe from the trailing edge opens. */
  readonly remindMenu: (item: InboxFields) => RowSubmenu;
  /** Resolves the open thread, which a full swipe from the trailing edge runs. */
  readonly onResolve: (item: InboxFields) => void;
};

/**
 * A run of Inbox items, each on its own `InboxRow`, recycled as the list
 * scrolls, so an Inbox of a thousand threads mounts only the rows near the
 * screen: the one run every list of Inbox items draws, the Search tab's
 * among them.
 */
export function InboxItemRows({
  listed,
  onAtEnd,
  ...acts
}: InboxRowActs & {
  readonly listed: readonly InboxListed<InboxAnyHolder>[];
  /** Told whether the run's last row stands on the screen; none where nothing reads past the rows. */
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  return (
    <RowForEach data={listed} keyOf={(each) => each.item.id} onAtEnd={onAtEnd}>
      {(each) => <InboxItemRow listed={each} {...acts} />}
    </RowForEach>
  );
}

/** One Inbox item's row, under its task, or the agent on no task that posted it, a Manager, as every list of Inbox items draws it, Search's Recent among them, where it stands among other kinds' rows. */
export function InboxItemRow({
  listed: { holder, item },
  ...acts
}: InboxRowActs & { readonly listed: InboxListed<InboxAnyHolder> }) {
  const task = holderTask(holder);

  return (
    <InboxRow
      item={item}
      holder={holder}
      taskId={task?.id}
      workspaceId={holderWorkspaceId(holder)}
      taskName={holderName(holder)}
      taskStatus={task?.status}
      managerFace={"agent" in holder ? holder.agent.face : undefined}
      {...acts}
    />
  );
}

/** What an Inbox row hands the Activity row it draws, but the decide it answers in place. */
type ActivityShown = Omit<ComponentProps<typeof ActivityRow>, "options" | "note">;

/**
 * One Inbox item's row, as the Activity tab lists it (`ActivityRow`): who
 * did what, an agent by its tile or a Manager's face, a member by their
 * picture, wearing the glyph of what the thread is, copper while it needs
 * the reader; its task, its title, and the teammate it waits on before
 * the time, or when its reminder comes due; and, for a decide waiting on
 * the reader, its options answered in one press (`DecideRow`). A swipe
 * from the leading edge marks it read or unread, and one from the trailing
 * edge resolves it while it stands open, which a full swipe runs, or opens
 * Remind me. A long press lifts its preview, the thread's newest messages,
 * over the same acts. On an iPad it drags out as its vespin.dev link. Note
 * that its words are read once for each message (`inboxActivity`, kept
 * with the item), so a row drawn again reads none of its markdown anew.
 */
function InboxRowView({
  item,
  holder,
  taskId,
  workspaceId,
  taskName,
  taskStatus,
  managerFace,
  readerId,
  pictureOf,
  onMark,
  remindMenu,
  onResolve,
}: InboxRowActs & InboxRowThread) {
  // Note that the row reads neither the minute nor the day: its time moves on inside `ActivityRow`, and Remind me's menu, handed in, moves on as the day turns (`useRemind`).
  const unread = isUnread(item);
  const waitsOn = inboxWaitsOn(item);
  const { name: agentName, harness } = useAgentLabel(item.agentId);
  const links = useRowLinkNames(item);
  const title = cardTitle(item.title, links);
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);
  const keeping = useKeeping();

  const activity = useMemo(() => inboxActivity(item, readerId), [item, readerId]);

  const link = linkOf(
    { kind: LINK_DESTINATION.INBOX_ITEM, taskId, itemId: item.id },
    workspaceStep,
  );

  // Note that only the thread's tail is read for its preview, since the preview draws its newest few messages alone.
  const messages = useMemo(
    () =>
      previewMessages(
        inboxThreadMessages({ ...item, thread: item.digest.tail }, agentName, readerId),
        pictureOf,
        harness,
      ),
    [item, agentName, readerId, pictureOf, harness],
  );

  const resolve =
    item.status === INBOX_STATUS.OPEN
      ? [
          {
            label: RESOLVE,
            symbol: GLYPH.RESOLVED,
            tone: ROW_ACTION_TONE.DONE,
            onPress: () => onResolve(item),
          } as const,
        ]
      : [];

  const mark = {
    label: unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
    symbol: unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
    tone: ROW_ACTION_TONE.READ,
    onPress: () => onMark(item, !unread),
  } as const;

  const { by } = activity;
  const member = by.agent ? undefined : by.member;

  const shown: ActivityShown = {
    id: item.id,
    who: by.agent ? agentName : inboxMemberName(member, readerId),
    did: activity.did,
    face: by.agent
      ? { agent: true, harness, manager: managerFace }
      : {
          agent: false,
          person: {
            name: member?.name ?? inboxMemberName(member, readerId),
            id: member?.userId,
            picture: member === undefined ? undefined : pictureOf(member.userId),
          },
        },
    kind: activity.kind,
    needsYou: activity.needsYou,
    // Note that a thread on no task names its agent alone, who already leads the row.
    task: taskStatus === undefined ? undefined : { name: taskName, status: taskStatus },
    title,
    aside: activity.aside,
    unread,
    done: isDone(item),
    waitsOn:
      waitsOn === undefined || waitsOn.userId === readerId
        ? undefined
        : { name: waitsOn.name, id: waitsOn.userId, picture: pictureOf(waitsOn.userId) },
    at: item.updatedAt,
    due: item.remindAt,
    trailingActions: [...resolve, remindMenu(item)],
    leadingActions: [mark],
    link,
    // Note that the long press holds the panel's row menu in its order (`useInboxItemActions`): Copy link, then Mark as read or unread, Remind me and Resolve, its swipes standing behind the swipe alone.
    menu: [
      [
        {
          label: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
          symbol: GLYPH.LINK,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => keeping.copyWords(link),
        },
      ],
      [mark, remindMenu(item), ...resolve],
    ],
    preview: threadPreview({
      title,
      task: { name: taskName, status: taskStatus },
      messages,
    }),
  };

  if (activity.decide === undefined) return <ActivityRow {...shown} />;

  return (
    <DecideRow
      shown={shown}
      decide={activity.decide}
      item={item}
      holder={holder}
      readerId={readerId}
    />
  );
}

/**
 * An Activity row whose decide waits on the reader, its options answered in
 * one press through the thread's own box (`useThreadAnswer`'s `sendAnswer`),
 * so the answer is drawn over the thread at once, said where it did not go,
 * and kept Not delivered as a reply from the thread's page would be, while
 * the words typed on that page stay in its box. The press only glances at
 * the thread, so it marks nothing read and nods to nothing.
 */
function DecideRow({
  shown,
  decide,
  item,
  holder,
  readerId,
}: {
  readonly shown: ActivityShown;
  readonly decide: InboxDecideAsk;
  readonly item: ListedRow;
  readonly holder: InboxAnyHolder;
  readonly readerId: string | undefined;
}) {
  // Note that the row's item carries its thread's digest alone, whose open asks hold the decide the answer goes to.
  const listed = useMemo(() => {
    const { digest, ...fields } = item;

    return {
      holder,
      item: { ...fields, thread: inboxDigestThread(digest) },
      glance: true as const,
    };
  }, [item, holder]);

  const answer = useThreadAnswer(listed, readerId);
  const recommended = recommendedLabels(decide);

  const options = decide.options.map((option) => ({
    label: option.label,
    recommended: recommended.includes(option.label),
    onPress: () => answer.sendAnswer({ ...EMPTY_INBOX_DRAFT, choices: [option.label] }),
  }));

  return <ActivityRow {...shown} options={options} note={answer.note} />;
}

/** The props a row compares by what they hold rather than which object they are (`sameInboxRow`): its thread's item and the Manager's face, which a delivery can hand back anew unmoved. */
const READ_FOR_WHAT_IT_HOLDS: ReadonlySet<string> = new Set(["item", "managerFace"]);

/** Whether two holders name the same task, or the same agent on no task, which is all a row reads of its holder beside the fields it takes one by one. */
function sameHolder(one: InboxAnyHolder, other: InboxAnyHolder): boolean {
  if ("task" in one) return "task" in other && one.task.id === other.task.id;

  return "agent" in other && one.agent.id === other.agent.id;
}

/**
 * Whether a row draws the same from `one` as from `other`: every prop the
 * same object, but its thread's item and its Manager's face, each the same
 * object or one that reads the same (`Equal.equals`, Effect's structural
 * equality), and its holder, one naming the same task or agent
 * (`sameHolder`). Note that the item is read
 * for what it holds rather than which object it is, because a delivery can
 * hand back a thread that did not move as a new object, which drew every
 * row again and parsed each preview anew on every delivery (vjprofb3's
 * holds at 1×).
 */
function sameInboxRow(
  one: InboxRowActs & InboxRowThread,
  other: InboxRowActs & InboxRowThread,
): boolean {
  const keys = Struct.keys(one);

  return (
    keys.length === Struct.keys(other).length &&
    keys.every(
      (key) =>
        one[key] === other[key] ||
        (key === "holder" && sameHolder(one.holder, other.holder)) ||
        (READ_FOR_WHAT_IT_HOLDS.has(key) && Equal.equals(one[key], other[key])),
    )
  );
}

// Note that a row draws again only as its thread or what it reads of the list moves, because a delivery to the Inbox otherwise draws every row again and holds the JS thread.
const InboxRow = memo(InboxRowView, sameInboxRow);

/**
 * What the list stands where it lists nothing: that the account's feed is
 * still on its first read, or could not be read, with Try again, rather than an
 * empty Inbox over threads not yet read; else nothing its search found, or
 * nothing its scope holds, with the press to the scope that holds something
 * (`inboxScopeInstead`), as the panel's empty Inbox offers it, so an empty
 * scope is never a dead end.
 */
function InboxEmpty({
  show,
  search,
  searching,
  feed,
  read,
  counts,
  onRetry,
  onShow,
  whose,
  words = LIST_WORDS.ACTIVITY,
}: {
  /** The list's words, Activity's unless an agent's own Inbox draws it. */
  readonly words?: ListWords;
  readonly show: InboxShow;
  /** Whom the items listed are addressed to, in whose words the list says it holds none. */
  readonly whose: InboxWhose;
  readonly search: string;
  /** Whether the service is still asked for the items the search finds past what the phone holds. */
  readonly searching: boolean;
  readonly feed: InboxFeed;
  readonly read: boolean;
  readonly counts: InboxCounts;
  readonly onRetry: () => void;
  readonly onShow: (show: InboxShow) => void;
}) {
  // Note that a feed that failed stays failed, but one that answered still reads until the screen's own rows answered, since the kept rows load after the document says the feed stands.
  if (feed !== INBOX_FEED.FAILED && (feed === INBOX_FEED.READING || !read))
    return <EmptyState title={words.reading} symbol={words.glyph} loading />;

  if (feed === INBOX_FEED.FAILED) {
    return (
      <EmptyState
        title={words.notRead}
        symbol={GLYPH.FAILED}
        readFailed
        action={{ label: TRY_AGAIN, onPress: onRetry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (search.trim() !== "") {
    // Note that a search that found nothing here says so only once the service's search of its words has answered too, since an older item comes only with it.
    if (searching)
      return <EmptyState title={SEARCHING_OLDER_INBOX} symbol={GLYPH.SEARCH} loading />;

    return (
      <EmptyState
        title={noResultsForWords(search)}
        symbol={GLYPH.SEARCH}
        description={NO_RESULTS_HINT}
      />
    );
  }

  const instead = inboxScopeInstead(show, counts);

  return (
    <EmptyState
      title={INBOX_SHOW_EMPTY[whose.kind][show]}
      symbol={words.glyph}
      action={
        instead === undefined
          ? undefined
          : {
              label: instead.label,
              onPress: () => onShow(instead.show),
              look: BUTTON_LOOK.BORDERED,
            }
      }
    />
  );
}

/**
 * Activity's scopes as the system's control under its title (`ScopeControl`):
 * the panel's own (`INBOX_SCOPES`), Questions, Open, All, and Reminders, in
 * its words, the account's scope chosen, standing as the list's first row in
 * `look`. Note that the segments are plain words with no count, as round 4's
 * Activity draws them, since the tab's badge already says how many need the
 * reader.
 */
function scopeSegments(
  show: InboxShow,
  choose: (show: InboxShow) => void,
  look: ScopeLook,
): ListScopes {
  return {
    label: SCOPE_LABEL,
    look,
    scopes: INBOX_SCOPES.map(
      (scope): Scope => ({
        label: INBOX_SHOW_LABEL[scope],
        selected: scope === show,
        onPress: () => choose(scope),
      }),
    ),
  };
}

/** The Inbox's ⋯ menu: Select, which turns the list to Select mode as Mail's menu does, and Mark all as read; then Addressed to and Pinned tasks first, as the panel's View options offers them (`viewEntries`). Its scopes stand under the title instead (`scopeSegments`). */
function moreMenu(
  view: Pick<BarMenu, "submenus" | "groups">,
  listed: readonly InboxListed<InboxAnyHolder>[],
  markAll: (items: readonly ListedRow[]) => void,
  select: { readonly listed: boolean; readonly onSelect: () => void },
): BarMenu {
  return {
    ...MORE,
    ...view,
    choices: [],
    actions: [
      {
        label: SELECTION_WORDS.SELECT,
        symbol: GLYPH.SELECT,
        disabled: !select.listed,
        onPress: select.onSelect,
      },
      {
        label: MARK_ALL_READ,
        symbol: GLYPH.MARK_ALL_READ,
        disabled: !listed.some(({ item }) => isUnread(item)),
        onPress: () => markAll(listed.map(({ item }) => item)),
      },
    ],
  };
}

/**
 * The ⋯ menu's view choices after its scopes, the account's as the panel's
 * View options offers them: Addressed to, where it narrows the scope shown
 * (`narrowedByWhose`), Anyone or Me, and the teammate the account names
 * where one is, its choice checked; then Pinned tasks first, a switch,
 * where the list splits its pinned tasks' threads (`pinned`). Note
 * that the phone offers no other teammate, having no people menu to list
 * them by; one chosen on the Mac stands here, and Me or Anyone lets it go.
 */
function viewEntries(
  show: InboxShow,
  { whose, onWhose }: InboxWhoseChoice,
  pinned: InboxPinnedFirst | undefined,
): Pick<BarMenu, "submenus" | "groups"> {
  const named = whose.kind === INBOX_WHOSE.PERSON ? [whose] : [];

  const addressed: BarMenu = {
    label: INBOX_VIEW_WORDS.WHOSE,
    symbol: GLYPH.PEOPLE,
    choices: [
      {
        label: INBOX_VIEW_WORDS.ANYONE,
        on: whose.kind === INBOX_WHOSE.EVERYONE,
        onPress: () => onWhose(EVERYONES),
      },
      {
        label: INBOX_VIEW_WORDS.ME,
        on: whose.kind === INBOX_WHOSE.MINE,
        onPress: () => onWhose(MINE),
      },
      ...named.map((person) => ({
        id: person.userId,
        label: person.name,
        on: true,
        onPress: () => onWhose(person),
      })),
    ],
    actions: [],
  };

  return {
    submenus: narrowedByWhose(show) ? [addressed] : [],
    groups:
      pinned === undefined
        ? []
        : [
            {
              choices: [
                {
                  label: INBOX_VIEW_WORDS.PINNED_FIRST,
                  symbol: GLYPH.PIN,
                  on: pinned.pinnedFirst,
                  onPress: () => pinned.onPinnedFirst(!pinned.pinnedFirst),
                },
              ],
              items: [],
            },
          ],
  };
}

/** A menu standing dimmed while `dim` holds, so a bar keeps its place for it and VoiceOver hears it as dimmed, as Mail's edit bar stands Remind me until a message is chosen. */
function dimmedWhile(dim: boolean, menu: BarMenu): BarMenu {
  return dim ? { ...menu, disabled: true } : menu;
}

/**
 * What the Inbox offers for the threads chosen in Select mode, as the panel's
 * selection does (`inbox-selection.tsx`): Mark as read while one is unread,
 * else Mark as unread; Remind me, its time set on every one; and Resolve
 * while one is open, each taking only the threads it would change. Each act
 * lets Select mode go, as Mail's do. Note that every act keeps its place,
 * dimmed while it would change nothing, as Mail's edit bar stands its acts
 * dimmed until a message is chosen, so the bar never pops in on the first
 * tick nor shifts as Resolve comes and goes.
 */
function chosenActs(
  chosen: readonly ListedRow[],
  acts: ReturnType<typeof useInboxActs>,
  remind: ReturnType<typeof useRemind>,
  stop: () => void,
): readonly BarFootItem[] {
  const none = chosen.length === 0;
  const unread = chosen.filter(isUnread);
  const open = chosen.filter((item) => item.status === INBOX_STATUS.OPEN);
  const marking = unread.length > 0 ? unread : chosen;

  return [
    {
      label: unread.length > 0 || none ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
      symbol: unread.length > 0 || none ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
      disabled: none,
      onPress: () => {
        if (none) return;
        acts.markMany(marking, unread.length === 0);
        stop();
      },
    },
    dimmedWhile(none, remind.menu(chosen, stop)),
    {
      label: RESOLVE,
      symbol: GLYPH.RESOLVED,
      disabled: open.length === 0,
      onPress: () => {
        if (open.length === 0) return;
        acts.resolveMany(open);
        stop();
      },
    },
  ];
}

/**
 * A menu's acts as the stack bar's own menu items, each with what it says
 * under its words, such as when a reminder's time comes due, dimmed or red
 * as the act asks, for Select mode's bar at the foot. Note that it's a
 * function of elements rather than a component, because the bar's menu
 * takes only its own items as children.
 */
function toolbarMenuActions(menu: BarMenu) {
  return menu.actions.map((action) => (
    <Stack.Toolbar.MenuAction
      key={action.label}
      {...(action.symbol === undefined ? {} : { icon: glyphSymbol(action.symbol) })}
      {...(action.detail === undefined ? {} : { subtitle: action.detail })}
      disabled={action.disabled === true}
      destructive={action.destructive === true}
      onPress={action.onPress}
    >
      {action.label}
    </Stack.Toolbar.MenuAction>
  ));
}

/** What an agent is called by and wears: the name the panel names it by, the harness its model runs in, whose mark its tile wears, and a Manager's face; the unlisted name and no harness or face where `agent` is none. */
function agentLabelOf(agent: ListedAgent | undefined): {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  /** A Manager's face, which a menu naming it leads with; none for a coder. */
  readonly face: ManagerFace | undefined;
} {
  return agent === undefined
    ? { name: UNLISTED_AGENT, harness: undefined, face: undefined }
    : { name: agentNameOf(agent), harness: providerOf(agent.model), face: agent.face };
}

/** An agent's label (`agentLabelOf`) as the task list's collections hold it, which a list of many rows reads without a read of its own for each. */
function useAgentLabel(agentId: string): ReturnType<typeof agentLabelOf> {
  return agentLabelOf(useAgentRow(agentId));
}

/** The threads either side of an open one, in the order it steps through, which it hands on with each step; none at an end. */
type ThreadSteps = {
  readonly order: readonly string[];
  readonly previous?: string | undefined;
  readonly next?: string | undefined;
};

/**
 * Where a thread stands: a compact window's pushed screen, whose stack's bar
 * names the thread and holds the path in its ⋯ menu, and which draws its own
 * Remind me sheet, or a split view's detail, which opens the sheet its screen
 * draws outside the split view.
 */
type ThreadPlace =
  | { readonly inStack: true; readonly steps: ThreadSteps }
  | {
      readonly inStack: false;
      /** Remind me's times on a thread, from its screen, which draws the picker sheet outside the split view. */
      readonly remindMenu: (item: InboxFields) => BarMenu;
      /** Selects another thread in the split view, such as one the box just started. */
      readonly onOpen: (id: string) => void;
    };

/** The route an Inbox thread is pushed as on every tab's stack. */
const THREAD_ROUTE = "inbox/[id]";

/** The ⋯ a pushed thread's bar stands in the push's first frames, as the page's own looks, until the page hands it its menu. */
const THREAD_MENU_STANDING: BarMenu = { ...MORE, choices: [], actions: [] };

/** The ⋯ a pushed thread's bar stands while no thread is drawn, still read, refused, or missing: dimmed, since it holds nothing to do. */
const THREAD_MENU_DIMMED: BarMenu = { ...THREAD_MENU_STANDING, disabled: true };

/** A pushed thread's trailing bar items: the press to the thread before it and after it, none at the list's end, and its ⋯ menu. */
type ThreadBarItems = {
  readonly previous: (() => void) | undefined;
  readonly next: (() => void) | undefined;
  readonly menu: BarMenu;
  /** Whether the window stands its bars as a side rail (`useSideRail`), where ⋯ stands as the bar's own menu. */
  readonly rail: boolean;
};

/**
 * A pushed thread's trailing bar: its arrows and its ⋯, the one shape the
 * stack declares for the route and the thread's page fills in. Note that the
 * arrows and ⋯ stand in one bar, since a screen's last `Stack.Toolbar` of a
 * placement replaces the ones before it, and an arrow at the list's end
 * stands dimmed rather than gone, so the other one never moves under the
 * thumb, as Mail's do. Note that a glyph here is named as a symbol, as ⋯'s
 * is, because a top bar loads an `xcasset` as a React Native image, which
 * drew our Lucide symbol sets as empty glass. Note that ⋯ stands as every
 * pushed page's does (`stackBarMenu`): SwiftUI's menu, or the bar's own where
 * the window stands a side rail, as the folded iPhone Duo's, which drops a
 * hosted view.
 */
function threadBar({ previous, next, menu, rail }: ThreadBarItems) {
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        accessibilityLabel={STEP_WORDS.PREVIOUS}
        disabled={previous === undefined}
        icon={glyphSymbol(GLYPH.PREVIOUS_ITEM)}
        onPress={previous ?? doNothing}
      >
        {STEP_WORDS.PREVIOUS}
      </Stack.Toolbar.Button>
      <Stack.Toolbar.Button
        accessibilityLabel={STEP_WORDS.NEXT}
        disabled={next === undefined}
        icon={glyphSymbol(GLYPH.NEXT_ITEM)}
        onPress={next ?? doNothing}
      >
        {STEP_WORDS.NEXT}
      </Stack.Toolbar.Button>
      {stackBarMenu(menu, rail)}
    </Stack.Toolbar>
  );
}

/**
 * The thread route's bar as its tab's stack declares it, a child of the
 * stack's `Stack` (`TabStack`): the back button named for the Inbox, no
 * title yet, and its arrows and ⋯ as the page's own look, so the push's
 * first frame stands the thread's own bar. The page fills in its name, its
 * live arrows, and its menu (`ThreadDetail`). It is a call rather than a
 * component, since the stack reads its children's types.
 *
 * Note that it is declared on the stack rather than only by the page,
 * because a page's `Stack.Screen` and `Stack.Toolbar` apply in a layout
 * effect after it mounts, a commit after the push, and the slide kept the
 * Inbox's items over the thread, with no back button, until it ended.
 * Note that the stand-ins look live rather than dimmed, because UIKit takes
 * no press while a push slides and the page's own replace them as it
 * mounts, so a dimmed stand-in would only light up under the reader's eye.
 */
export function threadRouteBar(rail: boolean) {
  return (
    <Stack.Screen name={THREAD_ROUTE} options={{ headerBackTitle: INBOX_TITLE, title: "" }}>
      {threadBar({ previous: doNothing, next: doNothing, menu: THREAD_MENU_STANDING, rail })}
    </Stack.Screen>
  );
}

/**
 * A thread's page from its item: its path, its subject, each message with
 * its files as they are read, and the box at its foot that answers or
 * replies, the open ask's controls standing in it over its field, as the
 * panel's box holds them, with Remind me and Resolve in its ⋯ menu. A
 * compact window's pushed screen docks the box over the screen's foot,
 * above the keyboard, and holds the menu in the stack's bar; a split view's
 * detail stands both in its own column.
 *
 * Note that a split view's detail draws no Remind me picker of its own, and
 * opens its screen's instead, because the column stacks whatever it is
 * handed one under the other, so a sheet beside the page would take half
 * the column's height.
 */
function ThreadDetail({
  listed,
  readerId,
  place,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly place: ThreadPlace;
}) {
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const { holder, item } = listed;
  const title = cardTitle(item.title, useTitleLinkNames(item.title));
  // Note that a thread on no task, a Manager's, stands in its agent's workspace and names no task, as the panel's Inbox draws it under its agent alone.
  const task = holderTask(holder);
  const workspaceId = holderWorkspaceId(holder);
  // Note that a pull request a thread names opens in the app by its task's workspace.
  const openLink = useOpenLink(workspaceId);
  // Note that an agent the task list holds none of, such as an archived one, is read once by its id, so its messages still wear its harness's mark and its name.
  const { name: agentName, harness, face: agentFace } = agentLabelOf(useShownAgent(item.agentId));
  const pictureOf = useMemberPictures();
  // Note that a Manager's face stands in its tile on each message it wrote, read as a chip naming it reads it (`useChipMarkOf`), so the writer line and the app's menus wear one face.
  const agentMark = useChipMarkOf()({ kind: ENTITY_KIND.AGENT, agentId: item.agentId });

  const writerManager =
    agentMark?.kind === CHIP_MARK.MANAGER
      ? { face: agentMark.face, working: agentMark.working }
      : undefined;

  // Note that the reader's replies that did not go stand at the thread's foot as their own messages, marked Not delivered, as the panel keeps them.
  const undelivered = useUndeliveredShown(item);

  const messages = useMemo(
    () => inboxThreadMessages(undelivered.item, agentName, readerId),
    [undelivered.item, agentName, readerId],
  );

  // Note that an answered ask keeps its card at the head of the reply that answered it, one with no such card ends its message with Answered, and a withdrawn or replaced one keeps its card stepped back on its own message, as the panel draws a settled thread, so what was asked and picked still reads.
  const settledAsks = useMemo(() => {
    const thread = undelivered.item.thread ?? [];

    return {
      answered: inboxAnsweredAsks(thread),
      marked: inboxAnsweredMarks(thread),
      held: inboxHeldAsks(thread),
    };
  }, [undelivered.item]);

  const newerAsks = useMemo(() => newerAskMessages(undelivered.item), [undelivered.item]);

  const hostActs = useHostActs();

  // Note that the closers are named from the thread's own workspace's members, followed here, since a link may open a thread outside the workspace the phone works in.
  useLiveFollow(workspaceId, (id) =>
    hostActs[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }),
  );

  const memberFace = useMemberFaces(workspaceId);

  // What happened to the thread, its members named as the thread's own workspace names them, since a link may open a thread of another workspace than the one chosen.
  const events = useMemo(
    () =>
      inboxThreadEventsShown(item, {
        agentName,
        readerId,
        memberName: (userId) => memberFace(userId)?.name,
      }),
    [item, agentName, readerId, memberFace],
  );

  // Note that a file its open ask's options carry is read beside the messages' own, since its bytes come the same way.
  const media = useMemo(
    () => [...messagesMedia(messages), ...openAskMedia(item)],
    [messages, item],
  );

  // The videos and sound clips the words draw in place, by attachment, with which each is.
  const drawnPlayed = useMemo(
    () =>
      new Map(
        messages.flatMap((message) =>
          message.drawn.flatMap(({ kind, attachmentId }) =>
            kind === INBOX_MEDIA.VIDEO || kind === INBOX_MEDIA.AUDIO
              ? [[attachmentId, kind] as const]
              : [],
          ),
        ),
      ),
    [messages],
  );

  // The sizes the rows carry of the pictures the words draw in place, by attachment.
  const drawnSizes = useMemo(
    () =>
      new Map(
        messages.flatMap((message) =>
          message.drawn.flatMap((each) => {
            const size = carriedSize(each);

            return each.kind === INBOX_MEDIA.PICTURE && size !== undefined
              ? [[each.attachmentId, size] as const]
              : [];
          }),
        ),
      ),
    [messages],
  );

  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);

  // A video the system's player cannot read opens with its thread on vespin.dev in Safari, which plays it.
  const openThreadOnWeb = useOpenThreadOnWeb(workspaceId);
  const openOnWeb = () => openThreadOnWeb({ taskId: task?.id, itemId: item.id });

  // Note that a reply's files sent from the phone are drawn from their own bytes until the read carries it and after, so a sent photo never waits on a read of itself.
  const pending = useCallback(
    (itemId: string, attachmentId: string) => pendingThreadFile(itemId, attachmentId, item.thread),
    [item.thread],
  );

  const threadFiles = useThreadMedia(item.id, media, pending);
  const { pictureSizes, sourceOf, retry } = threadFiles;
  useReplyDrawnCount(item.thread);
  useReadOnOpen(listed);
  useScreenActivity((all) => threadActivity(listed, all));
  useNoteOpened({
    kind: SEARCH_FOUND_KIND.INBOX,
    id: item.id,
    workspaceId,
  });
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  // Note that a press on a message's writer opens their page, the agent's or a member's, as the panel's writer opens theirs.
  const writerOpen = useWriterOpen();

  // Whether this thread still stands, so a start that answers after the reader left it opens nothing over where they went.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;

    return () => {
      shown.current = false;
    };
  }, []);

  const navigation = useNavigation();
  // Note that a thread opened from an agent's own Inbox keeps standing as a page over it through the threads that replace it, since one that dropped the mark would hand itself to the split view and pop the agent's list.
  const { [STAYS_PAGE.PARAM]: stays } = useLocalSearchParams<{ [STAYS_PAGE.PARAM]?: string }>();

  const threadRoute = (id: string) => {
    const pathname = onOwnTab(`/inbox/${encodeURIComponent(id)}`);

    return stays === undefined ? pathname : { pathname, params: { [STAYS_PAGE.PARAM]: stays } };
  };

  // A thread the box started opens in this one's place only while this one is in front when the start answers, since the reader may have switched tabs or pushed a page over it meanwhile, and a covered screen stays mounted.
  const openStarted = (id: string) => {
    if (!shown.current || !navigation.isFocused()) return;

    if (place.inStack) router.replace(threadRoute(id));
    else place.onOpen(id);
  };

  // An arrow opens the thread above or below in this one's place, as Mail's message arrows do, so Back still lands on the list.
  const stepTo = (id: string | undefined) => {
    if (id === undefined || !place.inStack) return;
    handedOrders.set(id, place.steps.order);
    router.replace(threadRoute(id));
  };

  // The press that steps to a thread beside this one, none at the list's end.
  const stepOf = (id: string | undefined) => (id === undefined ? undefined : () => stepTo(id));

  // Note that a pushed thread stands its arrows' steps for the iPad's K and J while it's the screen in front; a split view's list stands its own (`InboxSplitScreen`).
  const focused = useIsFocused();
  const rail = useSideRail();
  useStandFrontSteps(place.inStack ? place.steps : {}, stepTo, place.inStack && focused);

  const answer = useThreadAnswer(listed, readerId, openStarted);
  const remind = useRemind();
  const inboxActs = useInboxActs();
  const keeping = useKeeping();
  const inStack = place.inStack;
  const remindMenu = place.inStack ? remind.itemMenu : place.remindMenu;

  const doors = {
    onMark: (unread: boolean) => inboxActs.mark(inboxRowOf(item), unread),
    remind: remindMenu(item),
    onCopyLink: () =>
      keeping.copyWords(
        linkOf(
          { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id },
          workspaceStep,
        ),
      ),
  };

  const menu = threadMenu(item, answer, doors);
  // Note that a split view's detail bar stands the thread's main acts as glyphs, as Mail's stands Reply and Trash, and ⋯ keeps the rest; a compact window's stack keeps them all in ⋯.
  const acts = threadActs(item, answer, doors);

  // Note that the path opens its task and its agent as pages pushed over the thread on the stack it stands on, in any window, as the panel's crumbs open them, where the window stands a split view, the path heading the page over its title; a compact window's stack names the thread as its title, which can hold no menu, so there they lead the ⋯ menu instead, headed by the path. A thread on no task opens its agent alone. Each leads with its own mark: the task's status ring and the agent's harness.
  const openAgent = {
    label: PATH_OPENS.AGENT,
    ...agentLead(harness, agentFace),
    onPress: () => router.push(onOwnTab(iosAgentRoute(item.agentId))),
  };

  const pathActions: BarMenu["actions"] =
    task === undefined
      ? [openAgent]
      : [
          {
            label: PATH_OPENS.TASK,
            ...taskLead(task.status),
            onPress: () =>
              router.push(
                onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id })),
              ),
          },
          openAgent,
        ];

  const path = task === undefined ? [holderName(holder)] : [task.name, agentName];

  // Note that a compact window's ⋯ is headed by the thread's path over its task and agent, then the thread's acts and menus, as a split view's bar stands them.
  const compactMenu: BarMenu = {
    label: menu.label,
    symbol: menu.symbol,
    choices: [],
    actions: [],
    groups: [
      { title: path.join(PATH_PART), items: pathActions },
      { choices: menu.choices, items: [...menu.actions, ...(menu.submenus ?? [])] },
    ],
  };

  const messageWords = useMemo(() => messages.map((message) => message.words), [messages]);

  // Note that the rule under the thread's first message counts the replies it holds, never the reader's sends that did not go, which stand after them, and stands only once the whole thread is read, since until then the row's latest messages stand and the first of them is no root.
  // Note too that a read keeps a long thread's first message and its latest `MAX_MESSAGES_READ` alone, counting none of the rest, so a thread holding more than that stands no rule rather than a count short of its replies.
  const thread = item.thread ?? [];
  const root = thread[0];
  const whole = listed.reading !== true && thread.length <= INBOX_BOUNDS.MAX_MESSAGES_READ;

  const replies =
    whole && root !== undefined ? { root: root.id, count: thread.length - 1 } : undefined;

  const undeliveredLines = new Map(undelivered.lines.map((line) => [line.key, line]));

  const drawn: readonly ThreadMessage[] = messages.map((message, index) => {
    const answered = settledAsks.answered.get(message.id);
    const held = settledAsks.held.get(message.id);
    const newer = newerAsks.has(message.id);
    const links = { repository: holderRepository(holder), openLink };

    return {
      ...message,
      after: events.get(index),
      ...answeredParts(message, answered, { title: cardTitle(item.title), links }),
      // Note that an ask of a type this build does not know says where to answer it on its own message, as the panel's card does, rather than vanishing; the box still replies.
      held:
        held !== undefined ? (
          <HeldAskCard ask={held} title={cardTitle(item.title)} links={links} />
        ) : newer ? (
          <NewerAskCard words={NEWER_APP_ASK} />
        ) : undefined,
      settled: settledAsks.marked.has(message.id) ? INBOX_SETTLED_STANDING.ANSWERED : undefined,
      undelivered: undeliveredOf(undeliveredLines.get(message.id), answer),
      writer: {
        ...message.writer,
        id: message.writer.agent ? undefined : message.writer.userId,
        picture: message.writer.agent ? undefined : pictureOf(message.writer.userId),
        harness: message.writer.agent ? harness : undefined,
        manager: message.writer.agent ? writerManager : undefined,
        onOpen: writerOpen(item.agentId, message.writer),
      },
      ...messageFiles(message, threadFiles, openOnWeb),
    };
  });

  // Note that a picture the words name by one of the thread's own files is drawn from its bytes as read, and any other from the address it names.
  const pictureSource = (written: string): PictureRef | null | undefined => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    return named === undefined || named.itemId !== item.id ? written : sourceOf(named.attachmentId);
  };

  // Note that a picture the words name by one of the thread's own files stands at the size its row carries before its bytes land, so the thread never reflows as they do.
  const pictureSize = (written: string): ImageDimensions | undefined => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    return named === undefined || named.itemId !== item.id
      ? undefined
      : (pictureSizes.get(named.attachmentId) ?? drawnSizes.get(named.attachmentId));
  };

  // A picture the words name by one of the thread's own files is read again by its file; any other is drawn from its address and never fails a read of ours.
  const retryPicture = (written: string) => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    if (named !== undefined && named.itemId === item.id) retry(named.attachmentId);
  };

  // A video or a sound clip the words name as a picture is played where they name it, from its bytes as read.
  const videoAt = (written: string): MarkdownVideo | undefined => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));
    const kind = named?.itemId === item.id ? drawnPlayed.get(named.attachmentId) : undefined;

    if (named === undefined || kind === undefined) return undefined;

    return {
      source: sourceOf(named.attachmentId),
      label: PLAYED_LABEL[kind],
      audio: kind === INBOX_MEDIA.AUDIO,
      onOpenElsewhere: openOnWeb,
      onRetry: () => retry(named.attachmentId),
    };
  };

  // A chip's pull request in the thread is read through its task's own workspace, as the panel's Inbox reads it.
  const linkStanding = useLinkStandings(
    messageWords,
    holderRepository(holder),
    workspaces.find((each) => each.id === workspaceId),
  );

  const openOptionPage = useOpenOptionPage(workspaceId, openLink);

  // What the open ask's option media is drawn from and opened by, in the box's head.
  const askDoors: OptionMediaDoors = {
    source: sourceOf,
    retry,
    openPage: openOptionPage,
    openLink,
    openVideoElsewhere: openOnWeb,
    repository: holderRepository(holder),
  };

  // Note that each picture and recording of the thread reads its own source where it is drawn, under the thread, the open ask's option media in the composer among them, so one landing draws that file alone.
  const withPictures = (node: ReactNode) => (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      {node}
    </PicturesProvider>
  );

  const page = (
    <ThreadPage
      path={path}
      status={task?.status}
      manager={"agent" in holder ? holder.agent.face : undefined}
      pathActions={pathActions}
      title={title}
      messages={drawn}
      replies={replies}
      opening={events.get(-1)}
      repository={holderRepository(holder)}
      onOpenLink={openLink}
      pictureSource={pictureSource}
      pictureSize={pictureSize}
      onRetryPicture={retryPicture}
      videoAt={videoAt}
      linkStanding={linkStanding}
      standing={
        item.status === INBOX_STATUS.OPEN ? undefined : inboxSettledStanding(inboxRowOf(item))
      }
      {...(inStack
        ? {}
        : {
            pathInHead: true,
            // Note that an iPad's page column stands the thread's acts and ⋯ in its screen's own header (`StackColumnBar`), and the page none of its own.
            acts: APP_SIDEBAR ? [] : acts,
            menu: APP_SIDEBAR ? undefined : menuWithout(menu, acts),
            foot: (
              <ThreadComposer
                item={item}
                answer={answer}
                agentName={agentName}
                place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
                doors={askDoors}
                inColumn
              />
            ),
          })}
    />
  );

  if (!inStack) {
    return withPictures(
      APP_SIDEBAR ? (
        <>
          <StackColumnBar bar={{ acts, menu: menuWithout(menu, acts) }} />
          {page}
        </>
      ) : (
        page
      ),
    );
  }

  // Note that an iPad's page column stands the path in the bar, but an iPad window narrowed to compact, in Slide Over or a narrow Split View, stands the thread as a phone does.
  const pathInBar = APP_SIDEBAR && regular;

  return withPictures(
    <>
      {/* Note that a compact window's stack bar names the thread in the ink, as Messages names a conversation and the agent page names its agent, since the thread opens at its newest message with its heading out of sight; its path leads the ⋯ menu. An iPad's regular window stands only its path there, small and muted, as a task's or a pull request's bar does, its title heading the page, so the page names itself once and its path stays in sight as the thread opens at its newest message. */}
      <Stack.Screen
        options={{
          title: pathInBar ? path.join(PATH_PART) : title,
          headerTitleStyle: pathInBar
            ? { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED }
            : { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      {/* Note that the task the thread stands in, or the agent of one on no task, stands muted under its title as the bar's own subtitle, as the agent page stands its state, so the page says where it is with its heading out of sight; a thread wears no face, being no one's conversation. */}
      {pathInBar ? null : (
        <StackSubtitle
          words={task === undefined ? holderName(holder) : task.name}
          leading={regular}
        />
      )}
      {threadBar({
        previous: stepOf(place.steps.previous),
        next: stepOf(place.steps.next),
        menu: compactMenu,
        rail,
      })}
      <GlassDock
        bar={
          <ThreadComposer
            item={item}
            answer={answer}
            agentName={agentName}
            place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
            doors={askDoors}
          />
        }
      >
        <Screen>{page}</Screen>
      </GlassDock>
      {remind.sheet}
    </>,
  );
}

/** What stands where a thread named by its id is not drawn: that it is still read, that it could not be, with Try again, or that no such thread is the account's to read. */
function ThreadNotDrawn({
  feed,
  onRetry,
}: {
  readonly feed: InboxFeed;
  readonly onRetry: () => void;
}) {
  if (feed === INBOX_FEED.READING)
    return <EmptyState title={READING_ACTIVITY} symbol={GLYPH.INBOX} loading />;

  if (feed === INBOX_FEED.FAILED) {
    return (
      <EmptyState
        title={ACTIVITY_NOT_READ}
        symbol={GLYPH.FAILED}
        readFailed
        action={{ label: TRY_AGAIN, onPress: onRetry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  return <EmptyState title={THREAD_NOT_FOUND} symbol={GLYPH.NOT_FOUND} />;
}

/**
 * A split view's detail: the thread the list selected, read by its id as a
 * pushed screen reads it, so a link to a thread of a workspace the list does
 * not show still opens it, and one still read, refused, or missing says so.
 */
function ThreadColumn({
  id,
  remindMenu,
  onOpen,
}: {
  readonly id: string;
  readonly remindMenu: (item: InboxFields) => BarMenu;
  readonly onOpen: (id: string) => void;
}) {
  const { listed, readerId, feed, retry } = useInboxThread(id);

  if (listed === undefined) return <ThreadNotDrawn feed={feed} onRetry={retry} />;

  return (
    <ThreadDetail
      listed={listed}
      readerId={readerId}
      place={{ inStack: false, remindMenu, onOpen }}
    />
  );
}

/** What the tab's root screen holds above its two layouts, so a rotation or a fold keeps it: the list's search words and how to change them, and the Remind me picker sheet its rows' menus open. */
type InboxHeld = {
  /** The agent whose threads alone the list holds, for the Inbox pushed from its page; none for the tab's own Inbox. */
  readonly agent?: string | undefined;
  readonly search: string;
  readonly setSearch: (search: string) => void;
  readonly remind: ReturnType<typeof useRemind>;
  readonly scope: InboxScope;
  /** What the feed lists, Needs you, Unread, or All, this phone's own choice, held above the layouts so a rotation keeps it. */
  readonly feedList: FeedListChoice;
};

/**
 * Lets the launch's splash go once the Inbox it landed on drew its first read
 * (`holdSplashForLanding`): its rows, the service's own answer of none, or
 * its failure; or as the Inbox goes before it drew, taken away by a guard or
 * turned off, so the splash never waits on a list no longer standing. A kept
 * read that held none lets it go by the splash's own bound (`splash.ts`).
 * Note that the feed reads as answered the moment the host tells the kept
 * rows (`kept`), before a row is placed under its task, so only the
 * service's answer stands for an Inbox holding none.
 */
function useInboxLandingDrawn(listed: boolean, feed: InboxFeed): void {
  const { data: kept = false } = useQuery({
    ...appStateQuery,
    select: (state) => state[LIVE_READ.INBOX_ITEMS].kept === true,
  });

  const drawn = listed || feed === INBOX_FEED.FAILED || (feed === INBOX_FEED.ANSWERED && !kept);

  useEffect(() => {
    if (drawn) releaseSplashForLanding();
  }, [drawn]);
  useEffect(() => releaseSplashForLanding, []);
}

/** What the list screens share: the scope and its control in `look`, the search, the listing under both, and the acts on it. */
function useInboxScreen(
  { agent, search, setSearch, remind, scope }: InboxHeld,
  look: ScopeLook,
  chosen?: string | undefined,
) {
  const { show, choose } = scope;
  const addressed = useInboxWhose();
  const pinned = useInboxPinnedFirst();
  const { whose } = addressed;
  // Note that an agent's Inbox lists its threads in one run, as the panel's agent's Inbox tab lists them, so it offers no Pinned tasks first.
  const runs = agent === undefined ? pinned : undefined;

  const listing = useInboxListing({
    show,
    search,
    chosen,
    pinnedFirst: runs?.pinnedFirst === true,
    whose,
    agent,
    // Note that only the Inbox tab's own All reads the account's older items, never an agent's Inbox, whose threads are one agent's.
    readsOlder: agent === undefined,
    // Note that an agent's Inbox searches only the threads it holds, its one agent's, so only the Inbox tab's own field asks the service for more.
    searchPlace: agent === undefined ? INBOX_SEARCH_PLACE.INBOX : undefined,
  });

  // Note that the Inbox shows the feed's answer once it lists rows, the kept ones drawn at launch among them, or once the feed answered with none in this scope.
  useAppReadyCount(listing.listed.length > 0 || listing.feed === INBOX_FEED.ANSWERED);
  useInboxLandingDrawn(listing.listed.length > 0, listing.feed);
  const acts = useInboxActs();
  const scopes = scopeSegments(show, choose, look);
  const selecting = useInboxChoosing();

  const menu = moreMenu(viewEntries(show, addressed, runs), listing.listed, acts.markAll, {
    listed: listing.listed.length > 0,
    onSelect: selecting.start,
  });

  // Note that only the threads still listed stand chosen, so a thread a scope, a search, or the service took away is never acted on unseen.
  const picked = selecting.choosing.on ? selecting.choosing.chosen : [];
  // Note that Select mode reaches only the rows drawn, so the thread the split view shows, kept among the steps though its run is folded (`inboxShownItems`), is never chosen without a row.
  const rows = listing.runs?.flatMap(({ items }) => items) ?? listing.shown;

  const pickedItems = rows.filter(({ item }) => picked.includes(item.id)).map(({ item }) => item);

  const choosing = selecting.choosing.on
    ? {
        rows: {
          chosen: pickedItems.map((item) => item.id),
          onChoose: selecting.choose,
        } satisfies RowChoosing,
        title:
          pickedItems.length === 0
            ? SELECTION_WORDS.SELECT_ITEMS
            : selectedWords(pickedItems.length),
        acts: chosenActs(pickedItems, acts, remind, selecting.stop),
        // Note that Select all takes every thread listed, and Deselect all lets them go once all are chosen, as Mail's edit bar leads with them.
        all: (pickedItems.length === rows.length && pickedItems.length > 0
          ? { label: SELECTION_WORDS.DESELECT_ALL, onPress: () => selecting.choose([]) }
          : {
              label: SELECTION_WORDS.SELECT_ALL,
              // Note that with nothing listed, such as under a search that finds nothing, Select all stands dimmed, so its press never lets go of the threads chosen before.
              disabled: rows.length === 0,
              onPress: () => selecting.choose(rows.map(({ item }) => item.id)),
            }) satisfies BarAction,
        done: { label: SELECT_DONE, onPress: selecting.stop } satisfies BarAction,
      }
    : undefined;

  return {
    show,
    choose,
    whose,
    search,
    setSearch,
    listing,
    acts,
    menu,
    scopes,
    remind,
    choosing,
    chooseStart: selecting.choose,
  };
}

// A compact window: the list, the account's photo opening Settings and the
// workspace switcher beside it at the bar's leading edge, and its search and
// its ⋯ menu as round glass buttons at its trailing one, its scopes as the
// system's segmented control under the title, each row pushing its thread
// as the Stack's next screen.
/** What an agent's own Inbox is headed by: the agent's name in the bar, "Inbox" under it, led by a Manager's face or the agent's harness mark, as its page heads it. */
type InboxHeading = {
  readonly title: string;
  readonly face: ManagerFace | undefined;
  readonly harness: ModelProvider | undefined;
};

function InboxStackList({ heading, ...held }: InboxHeld & { readonly heading?: InboxHeading }) {
  const router = useRouter();
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const rail = useSideRail();
  const onOwnTab = useOnOwnTab();
  const switcher = useWorkspaceSwitcher();
  const compose = useComposeAction();
  const feedLead = useFeedPagesLead();

  const {
    show,
    choose,
    whose,
    search,
    setSearch,
    listing,
    acts,
    menu,
    scopes,
    remind,
    choosing,
    chooseStart,
  } = useInboxScreen(held, SCOPE_LOOK.SEGMENTED);

  const { field, placement } = useListSearchField(search, setSearch);
  const words = heading === undefined ? LIST_WORDS.ACTIVITY : LIST_WORDS.AGENT_INBOX;
  // Note that only an agent's own Inbox is a page pushed open, from the threads capsule over its composer, and the tab's own list a root that pushes nothing.
  useOpenDrawnCount(
    held.agent === undefined ? undefined : PRODUCT_SURFACE.INBOX,
    listing.listed.length > 0,
  );

  // Note that Select mode names how many are chosen in the title's place, stands Select all where the switcher stood and Done where ⋯ stood, and its acts in a bar at the foot, the tab bar stepping aside for it (`useInboxChoosingOn`), as Photos does. Done is the bar's plain word, as Mail's is, since ending a selection commits nothing.
  // Note that the count stands inline in the bar, as Photos' Select Items does, rather than in the large title, because iOS left the large title blank once its words changed under it.
  return (
    <>
      <Stack.Screen
        options={{
          title: choosing?.title ?? heading?.title ?? INBOX_TITLE,
          // Note that an agent's Inbox is a page pushed over the agent, so its title stands inline, as every pushed page's does.
          headerLargeTitleEnabled: choosing === undefined && heading === undefined,
        }}
      >
        {choosing !== undefined ? null : (
          <Stack.SearchBar
            ref={field}
            placeholder={words.search}
            placement={placement}
            {...TAB_ROOT_SEARCH}
            onChangeText={(event) => setSearch(event.nativeEvent.text)}
            onCancelButtonPress={() => setSearch("")}
          />
        )}
      </Stack.Screen>
      {/* Note that an agent's own Inbox names the agent in the bar, "Inbox" under it, as its page names it over its state, since no tab around it says whose threads it holds. */}
      {heading === undefined || choosing !== undefined ? null : (
        <StackSubtitle
          words={AGENT_INBOX_WORDS}
          leading={regular}
          face={{
            title: heading.title,
            face: heading.face,
            harness: heading.harness,
            working: false,
          }}
        />
      )}
      {/* Note that Select mode's leading items replace the stack's, so over an iPad's Activity feed with the sidebar folded it leads with Show Sidebar itself (`useFeedPagesLead`). */}
      {choosing !== undefined ? (
        <Stack.Toolbar placement="left">
          {feedLead === undefined ? null : (
            <Stack.Toolbar.Button
              {...(feedLead.symbol === undefined ? {} : { icon: glyphSymbol(feedLead.symbol) })}
              tintColor={colors.TEXT}
              accessibilityLabel={feedLead.label}
              onPress={feedLead.onPress}
            >
              {feedLead.label}
            </Stack.Toolbar.Button>
          )}
          <Stack.Toolbar.Button
            variant="plain"
            disabled={choosing.all.disabled === true}
            onPress={choosing.all.onPress}
          >
            {choosing.all.label}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : held.agent === undefined ? (
        <SettingsBarButton switcher={switcher} />
      ) : null}
      <Stack.Toolbar placement="right">
        {choosing !== undefined ? (
          <Stack.Toolbar.Button variant="plain" onPress={choosing.done.onPress}>
            {choosing.done.label}
          </Stack.Toolbar.Button>
        ) : (
          // Note that ⋯ stands as every bar's ⋯ and View options do (`stackBarMenu`), so its glyph and its menu draw as the task and agent pages' do.
          stackBarMenu(menu, rail)
        )}
        {/* Note that New task's compose ends the bar, as Messages' and Mail's stand, on the tab's own Inbox alone, where it does not float over the tab bar (`COMPOSE_FLOATS`). */}
        {choosing !== undefined || held.agent !== undefined || COMPOSE_FLOATS ? null : (
          <Stack.Toolbar.Button
            icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
            accessibilityLabel={compose.label}
            onPress={compose.onPress}
          >
            {compose.label}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
      {choosing === undefined ? null : (
        <Stack.Toolbar placement="bottom">
          {/* Note that the acts stand side by side between two flexible spaces, so iOS 26 draws them in one glass capsule centered over the foot, as Files and Mail group their edit bar's acts, never a glass circle each spread across it. */}
          <Stack.Toolbar.Spacer />
          {choosing.acts.map((act) =>
            // Note that a glyph is named by `glyphIcon`, an SF Symbol as one and a Lucide glyph as an asset, because the bottom bar loads `icon` as an SF Symbol alone, which drew our Lucide glyphs as empty glass. A menu that would act on nothing, such as Remind me with no thread chosen, stands as a dimmed button, because the bar's menu draws its `disabled` live on iOS.
            isBarMenu(act) && act.disabled !== true ? (
              <Stack.Toolbar.Menu key={act.label} accessibilityLabel={act.label}>
                <Stack.Toolbar.Label>{act.label}</Stack.Toolbar.Label>
                <Stack.Toolbar.Icon {...glyphIcon(act.symbol)} />
                {toolbarMenuActions(act)}
              </Stack.Toolbar.Menu>
            ) : (
              <Stack.Toolbar.Button
                key={act.label}
                accessibilityLabel={act.label}
                disabled={act.disabled === true}
                onPress={isBarMenu(act) ? doNothing : act.onPress}
              >
                <Stack.Toolbar.Label>{act.label}</Stack.Toolbar.Label>
                {act.symbol === undefined ? null : (
                  <Stack.Toolbar.Icon {...glyphIcon(act.symbol)} />
                )}
              </Stack.Toolbar.Button>
            ),
          )}
          <Stack.Toolbar.Spacer />
        </Stack.Toolbar>
      )}
      {/* Note that New task floats over the tab bar on the tab's own Inbox alone, and steps aside in Select mode, as the tab bar does. */}
      <NewTaskFloats floats={choosing === undefined && held.agent === undefined}>
        <Screen>
          {/* Note that the list stands even with no thread, its empty state its one row, so a pull still reads the Inbox again. */}
          <InboxRows
            look={LIST_LOOK.PLAIN}
            listed={listing.shown}
            runs={listing.runs}
            readerId={listing.readerId}
            onSelect={(id) => {
              handedOrders.set(
                id,
                listing.shown.map(({ item }) => item.id),
              );

              const route = onOwnTab(
                iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: id }),
              );

              router.push(
                held.agent === undefined
                  ? route
                  : { pathname: route, params: { [STAYS_PAGE.PARAM]: STAYS_PAGE.PAGE } },
              );
            }}
            onRefresh={acts.refresh}
            onMark={acts.mark}
            remindMenu={remind.itemMenu}
            onResolve={acts.resolve}
            choosing={choosing?.rows}
            scopes={scopes}
            onChooseStart={chooseStart}
            olderPages={listing.olderPages}
            empty={
              listing.listed.length === 0 ? (
                <InboxEmpty
                  show={show}
                  whose={whose}
                  search={search}
                  searching={listing.searching}
                  feed={listing.feed}
                  read={listing.read}
                  counts={listing.counts}
                  onRetry={() => void acts.refresh()}
                  onShow={choose}
                  words={words}
                />
              ) : undefined
            }
          />
        </Screen>
      </NewTaskFloats>
    </>
  );
}

/**
 * The Inbox's list as a regular window's list column draws it: the threads
 * under the column's title, its ⋯ and its search, or Select mode's count,
 * Select all, Done and acts, the thread picked standing selected.
 */
function inboxListColumn(
  screen: ReturnType<typeof useInboxScreen>,
  selected: string | undefined,
  select: (id: string) => void,
) {
  const {
    show,
    choose,
    whose,
    search,
    setSearch,
    listing,
    acts,
    menu,
    scopes,
    remind,
    choosing,
    chooseStart,
  } = screen;

  const rows = (
    <InboxRows
      look={LIST_LOOK.PLAIN}
      listed={listing.shown}
      runs={listing.runs}
      readerId={listing.readerId}
      selected={selected}
      onSelect={select}
      onRefresh={acts.refresh}
      onMark={acts.mark}
      remindMenu={remind.itemMenu}
      onResolve={acts.resolve}
      choosing={choosing?.rows}
      scopes={scopes}
      onChooseStart={chooseStart}
      olderPages={listing.olderPages}
      empty={
        listing.listed.length === 0 ? (
          <InboxEmpty
            show={show}
            whose={whose}
            search={search}
            searching={listing.searching}
            feed={listing.feed}
            read={listing.read}
            counts={listing.counts}
            onRetry={() => void acts.refresh()}
            onShow={choose}
          />
        ) : undefined
      }
    />
  );

  return {
    chosen: selected !== undefined,
    view: rows,
    // Note that Select mode names how many are chosen in the column's title, leads its bar with Select all, stands Done where ⋯ stood, and its acts in the column's own bar at its foot.
    bar:
      choosing === undefined
        ? {
            title: INBOX_TITLE,
            menu,
            search: { placeholder: SEARCH_ACTIVITY, text: search, onChange: setSearch },
          }
        : {
            title: choosing.title,
            lead: [choosing.all],
            action: choosing.done,
            foot: choosing.acts,
          },
  };
}

// A regular window, such as the unfolded iPhone Duo's or an iPad's: the list
// under its scopes' menu picker, since the column cuts segments short, with
// its search and ⋯ menu in its bar and the selected thread beside it, in the
// tab's own split view beside the system's tab sidebar, as Mail stands a
// mailbox's mail beside a message. The Stack's header steps aside, since the split view draws each column's
// navigation bar itself.
function InboxSplitScreen({
  selected,
  select,
  held,
}: {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly held: InboxHeld;
}) {
  // Note that a split view's 320 pt list column cuts the segments' words short, so it stands the scopes as the system's menu picker.
  const screen = useInboxScreen(held, SCOPE_LOOK.MENU, selected);
  const { listing, remind } = screen;

  useSurfaceOpen(selected === undefined ? undefined : PRODUCT_SURFACE.THREAD, selected);

  // Note that the iPad's K and J step through the rows the list column shows now, its scope and its search as they stand, from the thread beside it, as the panel's step through the list on screen; only while the Inbox's root is focused, never under a page pushed over it on the tab's stack.
  const focused = useIsFocused();
  const shownIds = listing.shown.map(({ item }) => item.id);
  const at = selected === undefined ? -1 : shownIds.indexOf(selected);
  useStandFrontSteps(
    at < 0 ? {} : { previous: shownIds[at - 1], next: shownIds[at + 1] },
    select,
    focused && at >= 0,
  );

  const list = inboxListColumn(screen, selected, select);

  const detail =
    selected === undefined ? (
      <NoSelection title={noSelectionWords(TERM.INBOX_ITEM)} />
    ) : (
      <ThreadColumn key={selected} id={selected} remindMenu={remind.itemMenu} onOpen={select} />
    );

  // Note that with no thread picked the detail's bar keeps the thread's acts, dimmed, as Mail's bar stands over No Message Selected; a picked thread's page stands its own.
  const detailBar = selected === undefined ? { acts: NO_THREAD_ACTS } : undefined;

  const first = useListColumn(list);
  const firstDetailBar = useDetailColumnBar(detailBar);
  const build = useSplitBuild();

  return (
    <>
      {/* Note that the root keeps its title while its bar is hidden, because a page pushed over the split view names its back button by it, which iPadOS 26 shows and VoiceOver says as the route's name otherwise. */}
      {/* Note that an iPad's page column stands its screen's own header instead, which its columns draw (`TabColumns`). */}
      {APP_SIDEBAR ? null : <Stack.Screen options={{ headerShown: false, title: INBOX_TITLE }} />}
      <TabColumns build={build} {...first} detail={detail} detailBar={firstDetailBar} />
    </>
  );
}

/** What the feed's lists are called, as the panel's switch names them, and what the control choosing them is heard as. */
const FEED_LIST_WORDS = {
  LABEL: "Show",
  [FEED_LIST.NEEDS_YOU]: "Needs you",
  [FEED_LIST.UNREAD]: "Unread",
  [FEED_LIST.ALL]: "All",
} as const;

/** What the feed says while it lists nothing: all of it, under Unread, or, under Needs you, that the reader is caught up. */
const FEED_EMPTY = {
  ALL: "No activity yet",
  UNREADS: "No unread threads",
  CAUGHT_UP: "You're all caught up",
  SHOW_ALL: "Show all",
} as const;

/** Show unread, with how many threads are unread, as the panel's caught-up state offers it. */
function showUnreadWords(count: number): string {
  return `Show unread (${count})`;
}

/**
 * What the feed's screens share: the feed as it stands, its lists as the
 * system's segmented control under the title (a menu picker in a split
 * view's narrow column), each counting what it takes but All, its ⋯ menu
 * (Mark all as read), and what marks every entry read: the Inbox's items as
 * one write, each with a reminder come due cleared, and each Manager thread
 * and failed agent by its own mark, quietly, as the panel's Mark all as read
 * sends them.
 */
function useInboxFeedScreen(held: InboxHeld, look: ScopeLook) {
  const { list, chooseList } = held.feedList;
  const shown = useInboxFeed(list);
  const acts = useInboxActs();
  const hostActs = useHostActs();

  // Note that the splash waits on the feed drawing anything at all, never on the list chosen showing a card, so an empty Needs you lets it go as the cards it holds land.
  useAppReadyCount(shown.held > 0 || shown.feed === INBOX_FEED.ANSWERED);
  useInboxLandingDrawn(shown.held > 0, shown.feed);

  const markAll = () => {
    const items = shown.unread.flatMap((entry) =>
      entry.kind === FEED_ENTRY.TASK_THREAD
        ? [entry.item]
        : entry.kind === FEED_ENTRY.MANAGER_THREAD
          ? entry.asks.map(({ item }) => item)
          : [],
    );

    acts.markAll(items);
    clearDue(shown.unread.flatMap(dueItemIds), acts.remindMany);

    for (const entry of shown.unread) {
      const marked =
        entry.kind === FEED_ENTRY.MANAGER_THREAD
          ? { agentId: entry.thread.agentId, readMark: READ_MARK.READ, thread: entry.thread.rootId }
          : entry.kind === FEED_ENTRY.AGENT_FAILED
            ? { agentId: entry.agent.id, readMark: READ_MARK.READ }
            : undefined;

      if (marked !== undefined)
        hostActs[ACT_KIND.AGENTS_MARK_READ](marked).catch((cause: unknown) =>
          console.error("A feed entry was not marked read.", cause),
        );
    }
  };

  const counts = {
    [FEED_LIST.NEEDS_YOU]: shown.needing,
    [FEED_LIST.UNREAD]: shown.unreads,
    [FEED_LIST.ALL]: undefined,
  } as const satisfies Record<FeedList, number | undefined>;

  const scopes: ListScopes = {
    label: FEED_LIST_WORDS.LABEL,
    look,
    scopes: Object.values(FEED_LIST).map((each) => ({
      label: FEED_LIST_WORDS[each],
      count: counts[each],
      selected: each === list,
      onPress: () => chooseList(each),
    })),
  };

  const menu: BarMenu = {
    ...MORE,
    choices: [],
    actions: [
      {
        label: MARK_ALL_READ,
        symbol: GLYPH.MARK_ALL_READ,
        disabled: shown.unread.length === 0,
        onPress: markAll,
      },
    ],
  };

  return { shown, menu, scopes, list, chooseList, refresh: acts.refresh };
}

/**
 * What the feed stands where it lists nothing: still reading, failed with
 * Try again, or empty: caught up under Needs you, with a way on to the
 * unread, or nothing under Unread or All. Note that Needs you waits on the
 * Manager threads too before it says the reader is caught up, since a
 * mention in a thread needs them, and says the read failed where they did.
 */
function FeedEmpty({ screen }: { readonly screen: ReturnType<typeof useInboxFeedScreen> }) {
  const { feed, read, threads, retryThreads } = screen.shown;
  const needsYou = screen.list === FEED_LIST.NEEDS_YOU;
  const words = LIST_WORDS.ACTIVITY;
  const threadsFailed = needsYou && threads === THREADS_READ.FAILED;
  const failed = feed === INBOX_FEED.FAILED || threadsFailed;

  // Note that Try again reads again whichever read failed, the Inbox's and the Manager threads' alike.
  const tryAgain = () => {
    if (threadsFailed) retryThreads();

    if (feed === INBOX_FEED.FAILED) void screen.refresh();
  };

  const reading =
    feed === INBOX_FEED.READING || !read || (needsYou && threads === THREADS_READ.READING);

  if (!failed && reading) return <EmptyState title={words.reading} symbol={words.glyph} loading />;

  if (failed) {
    return (
      <EmptyState
        title={words.notRead}
        symbol={GLYPH.FAILED}
        readFailed
        action={{
          label: TRY_AGAIN,
          onPress: tryAgain,
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    );
  }

  if (needsYou) {
    const { unreads } = screen.shown;

    return (
      <EmptyState
        title={FEED_EMPTY.CAUGHT_UP}
        symbol={GLYPH.MARK_ALL_READ}
        action={
          unreads === 0
            ? { label: FEED_EMPTY.SHOW_ALL, onPress: () => screen.chooseList(FEED_LIST.ALL) }
            : {
                label: showUnreadWords(unreads),
                onPress: () => screen.chooseList(FEED_LIST.UNREAD),
              }
        }
      />
    );
  }

  return (
    <EmptyState
      title={screen.list === FEED_LIST.UNREAD ? FEED_EMPTY.UNREADS : FEED_EMPTY.ALL}
      symbol={words.glyph}
    />
  );
}

/** The feed's cards for a screen under its lists, each thread opened by `onOpenItem`. */
function feedView(
  screen: ReturnType<typeof useInboxFeedScreen>,
  held: InboxHeld,
  onOpenItem: (id: string) => void,
) {
  const { shown } = screen;

  return (
    <InboxFeedList
      entries={shown.entries}
      readerId={shown.readerId}
      workspaceId={shown.workspaceId}
      onOpenItem={onOpenItem}
      onRefresh={screen.refresh}
      narrowing={screen.list !== FEED_LIST.ALL}
      scopes={screen.scopes}
      messageMenu={held.remind.messageMenu}
      removeDue={held.remind.removeDue}
      empty={shown.entries.length === 0 ? <FeedEmpty screen={screen} /> : undefined}
    />
  );
}

/** The feed as a regular window's list column draws it: its cards under the column's title and its ⋯. */
function inboxFeedColumn(
  screen: ReturnType<typeof useInboxFeedScreen>,
  held: InboxHeld,
  select: (id: string) => void,
) {
  return {
    chosen: false,
    view: feedView(screen, held, select),
    bar: { title: INBOX_TITLE, menu: screen.menu },
  };
}

/**
 * How a card of the feed opens its thread where the feed stands alone in
 * its column: pushed as the tab's stack's next screen over the feed, as an
 * iPhone pushes it. Note that the thread is handed the feed's own threads in
 * their order, so its steps go only where the list chosen goes, never to the
 * classic list's scope.
 */
function useFeedPush(screen: ReturnType<typeof useInboxFeedScreen>): (id: string) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return (id) => {
    handedOrders.set(
      id,
      screen.shown.entries.flatMap((entry) =>
        entry.kind === FEED_ENTRY.TASK_THREAD ? [entry.item.id] : [],
      ),
    );
    router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: id })));
  };
}

/**
 * The Inbox feed in a compact window, as the panel's feed stands on a
 * phone: its cards under the large title, the account's photo and the
 * workspace switcher leading the bar, its lists under the title, and its ⋯
 * (Mark all as read) at its trailing edge, with New task's compose beside
 * it where it does not float over the tab bar; a card's thread pushed as the
 * Stack's next screen, a Manager's chat thread on the tab's stack.
 */
function InboxFeedStack({ held }: { readonly held: InboxHeld }) {
  const switcher = useWorkspaceSwitcher();
  const rail = useSideRail();
  const compose = useComposeAction();
  const screen = useInboxFeedScreen(held, SCOPE_LOOK.SEGMENTED);
  const open = useFeedPush(screen);

  return (
    <>
      <Stack.Screen options={{ title: INBOX_TITLE, headerLargeTitleEnabled: true }} />
      <SettingsBarButton switcher={switcher} />
      <Stack.Toolbar placement="right">
        {stackBarMenu(screen.menu, rail)}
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
        <Screen>{feedView(screen, held, open)}</Screen>
      </NewTaskFloats>
    </>
  );
}

/**
 * The Inbox feed on an iPad, alone in the page column of the system's split
 * view beside the sidebar, as Reminders stands a list beside its lists,
 * since a feed of answerable cards has no row to open beside it: the list
 * column between them stands aside at no width while it does
 * (`useFeedStandsAlone`, `app/_layout.tsx`). Its cards stand at the reading
 * width under the column's own large title, its lists as the segmented
 * control under it, which the column is wide enough for, its ⋯ (Mark all as
 * read) at the bar's trailing edge, and its lead the first content
 * column's, as a list column's bar leads: Show Sidebar while the sidebar is
 * folded (`useShowSidebarAct`), then New task's compose, always; a card's
 * thread is pushed over the feed in the same column, as an iPhone pushes
 * it, and Back comes back to the feed.
 */
function InboxFeedPage({ held }: { readonly held: InboxHeld }) {
  const screen = useInboxFeedScreen(held, SCOPE_LOOK.SEGMENTED);
  const open = useFeedPush(screen);
  const compose = useComposeAction();
  const showSidebar = useShowSidebarAct();
  const lead = showSidebar === undefined ? [compose] : [showSidebar, compose];

  return (
    <>
      {/* Note that the root stands its own header in its large title, since the stack hides a split root's from its first frame (`TabStack`), led by Show Sidebar while the sidebar is folded, since the system's own button would stand in the list column, which stands at no width beside the feed. */}
      <StackColumnBar bar={{ title: INBOX_TITLE, menu: screen.menu, lead }} large />
      <Screen>{feedView(screen, held, open)}</Screen>
    </>
  );
}

/** The Inbox feed in the unfolded iPhone Duo's window: its cards in the list column of the tab's own split view, the thread a card opened beside it, as the list's split view stands it. */
function InboxFeedSplitScreen({
  selected,
  select,
  held,
}: {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly held: InboxHeld;
}) {
  // Note that a split view's 320 pt list column cuts the segments' words short, so it stands the lists as the system's menu picker.
  const screen = useInboxFeedScreen(held, SCOPE_LOOK.MENU);
  const { remind } = held;

  useSurfaceOpen(selected === undefined ? undefined : PRODUCT_SURFACE.THREAD, selected);

  const list = inboxFeedColumn(screen, held, select);

  const detail =
    selected === undefined ? (
      <NoSelection title={noSelectionWords(TERM.INBOX_ITEM)} />
    ) : (
      <ThreadColumn key={selected} id={selected} remindMenu={remind.itemMenu} onOpen={select} />
    );

  const detailBar = selected === undefined ? { acts: NO_THREAD_ACTS } : undefined;
  const first = useListColumn({ ...list, chosen: selected !== undefined });
  const firstDetailBar = useDetailColumnBar(detailBar);
  const build = useSplitBuild();

  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: INBOX_TITLE }} />
      <TabColumns build={build} {...first} detail={detail} detailBar={firstDetailBar} />
    </>
  );
}

/**
 * The threads either side of an open one: in the order handed to it as it
 * opened, which it keeps while it stands, or, for one handed none or one that
 * order doesn't hold, in the kept scope's live rows, the open thread kept
 * among them, as the panel's list keeps the item its pane shows.
 */
function useThreadSteps(id: string): ThreadSteps {
  const { show } = useInboxScope();
  const { whose } = useInboxWhose();
  const { pinnedFirst } = useInboxPinnedFirst();
  const [handed] = useState(() => handedOrders.get(id));
  const ordered = handed?.includes(id) === true;

  // Note that the steps read the app's one read of the Inbox, never one of their own for the thread opened, so opening a thread reads nothing more; a thread the list's scope never shows has no steps but those it was handed.
  // Note too that a thread handed its order lists only what asks for attention, whose rows it never reads, so a thread opened under All never lays out the whole Inbox again beside the list under it.
  const listing = useInboxListing({
    show: ordered ? INBOX_SHOW.NEEDS_ME : show,
    search: "",
    pinnedFirst,
    whose,
  });

  // Note that the hand-off is taken once, so a later open of this thread with none handed, such as from a notification, never finds a stale one.
  useEffect(() => {
    handedOrders.delete(id);
  }, [id]);

  const order = ordered && handed !== undefined ? handed : listing.shown.map(({ item }) => item.id);

  const at = order.indexOf(id);

  return at < 0 ? { order } : { order, previous: order[at - 1], next: order[at + 1] };
}

/**
 * The Inbox tab's root screen: its list, laid out by the window's size
 * class. Note that a rotation or a fold swaps one layout for the other,
 * redrawing all under it, so what must outlive the swap is held here: the
 * search, and Remind me's picker sheet, drawn beside the layout rather than
 * in it, so a picker open on a thread stays open across the swap.
 */
export function InboxListScreen() {
  const shared = useContext(InboxHeldContext);

  return shared === undefined ? <InboxOwnRoot /> : <InboxLayouts held={shared} />;
}

/** The Inbox's root holding its own search, scope and Remind me sheet, where nothing above it holds them, as on an iPhone. */
function InboxOwnRoot() {
  const held = useInboxHeld();

  return (
    <>
      <InboxLayouts held={held} />
      {held.remind.sheet}
    </>
  );
}

/**
 * The Inbox's root laid out by the window's size class: the feed where the
 * account has it on (`EXPERIMENT.INBOX_FEED`), alone in a regular iPad
 * window's page column, else the list. Note that a compact iPad window, a
 * narrow Split View or Slide Over, collapses the root split view to the page
 * alone, with no sidebar to hold the workspace switcher, so it stands the
 * compact feed, whose bar leads with it, as an iPhone's does.
 */
function InboxLayouts({ held }: { readonly held: InboxHeld }) {
  const sizeClass = useWindowSizeClass();
  const feedOn = useInboxFeedOn();
  const feedAlone = feedOn && APP_SIDEBAR && sizeClass === WINDOW_SIZE_CLASS.REGULAR;
  // Note that the feed standing alone pushes the thread its route names over it, as a compact window does, so one a notification handed to the split view before the feed was read as on still opens.
  const { selected, select } = useSplitSelection(SPLIT_TAB.INBOX, feedAlone);

  if (feedAlone) return <InboxFeedPage held={held} />;

  if (sizeClass === WINDOW_SIZE_CLASS.REGULAR) {
    return feedOn ? (
      <InboxFeedSplitScreen selected={selected} select={select} held={held} />
    ) : (
      <InboxSplitScreen selected={selected} select={select} held={held} />
    );
  }

  return feedOn ? <InboxFeedStack held={held} /> : <InboxStackList {...held} />;
}

/** What the Inbox's root keeps across its layouts: its search, its scope, and Remind me's sheet, and the agent its list holds alone, for an agent's Inbox. */
function useInboxHeld(agent?: string): InboxHeld {
  const [search, setSearch] = useState("");
  const feedList = useFeedList();
  const remind = useRemind();
  const scope = useInboxScope();

  return { agent, search, setSearch, remind, scope, feedList };
}

/**
 * An agent's or a Manager's own Inbox, pushed over its page from the
 * threads capsule over its composer: the Inbox's own list, under the same
 * scope and search, holding only the threads that agent posted, as the
 * panel's agent's Inbox tab lists them, each row opening its thread over it.
 */
export function AgentInboxScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const held = useInboxHeld(id);
  const { name, face, harness } = useAgentLabel(id);

  return (
    <>
      <InboxStackList {...held} heading={{ title: name, face, harness }} />
      {held.remind.sheet}
    </>
  );
}

/** The Inbox's search, scope and Remind me sheet, held above an iPad's split view for its list column and its page alike; none elsewhere, where the Inbox's root holds its own. */
const InboxHeldContext = createContext<InboxHeld | undefined>(undefined);

/**
 * What an iPad's Inbox holds above the system's split view, so its list in
 * the middle column (`InboxListColumn`) and its root in the last one, which
 * draws the picked thread, read one search, one scope, and one Remind me
 * sheet, as columns under one root share it.
 */
export function InboxHeldProvider({ children }: { readonly children: ReactNode }) {
  const held = useInboxHeld();

  return (
    <InboxHeldContext value={held}>
      {children}
      {held.remind.sheet}
    </InboxHeldContext>
  );
}

/**
 * The Inbox's list in an iPad's middle column, beside the sidebar and the
 * picked thread: what the Inbox holds above the split view, the thread its
 * root picked standing selected, and a pick handed to that root; nothing
 * while the feed is on, which stands alone in the page column
 * (`InboxFeedPage`) while this column stands aside at no width.
 */
export function InboxListColumn() {
  const held = useContext(InboxHeldContext);
  const selected = useSplitPicked(SPLIT_TAB.INBOX);
  const pick = usePickInPlace(SPLIT_TAB.INBOX);
  const feedOn = useInboxFeedOn();

  if (held === undefined) throw new Error("An iPad's Inbox list stands under InboxHeldProvider.");

  return feedOn ? null : <InboxRowsColumn held={held} selected={selected} pick={pick} />;
}

/** The Inbox's rows in an iPad's middle column, the thread picked standing selected. */
function InboxRowsColumn({
  held,
  selected,
  pick,
}: {
  readonly held: InboxHeld;
  readonly selected: string | undefined;
  readonly pick: (id: string) => void;
}) {
  const list = inboxListColumn(useInboxScreen(held, SCOPE_LOOK.MENU, selected), selected, pick);

  return <ListColumn view={list.view} bar={list.bar} />;
}

/** Where a thread of a Manager's ask on one of its chat's messages opens instead: the Manager, the message, and the root of the chat thread it stands in, where the threads read holds it. */
type ChatAskPlace = {
  readonly agentId: string;
  readonly message: string;
  readonly root: string | undefined;
  /** Whether the Manager threads read answered, so the root it holds, or its lack, is known. */
  readonly known: boolean;
};

/**
 * Where a thread of a Manager's ask on one of its chat's messages opens
 * instead of the Inbox (`managerAskMessage`), as the panel's row lands it:
 * the chat's thread the message stands in, by its root where the Manager
 * threads read holds it, else by the message itself, whose thread's page
 * finds the thread a reply stands in; none for any other thread, and while
 * its agent is not yet listed.
 */
function useChatAskPlace(item: InboxFields | undefined): ChatAskPlace | undefined {
  const agent = useAgentRow(item?.agentId ?? "");
  const message = item === undefined ? undefined : managerAskMessage(item, agent?.kind);
  const { page, failed } = useManagerThreads(message !== undefined);

  if (item === undefined || message === undefined) return undefined;

  return {
    agentId: item.agentId,
    message,
    root: threadRootOf(page, item.agentId, message),
    known: page !== undefined || failed,
  };
}

/** The Inbox's pushed screen: one thread, named by the route's `id`, its path small in the bar over its heading; a Manager's ask on its chat opens in the chat's thread in its place (`useChatAskPlace`), a push's tap among them. */
export function InboxThreadScreen() {
  const params = useLocalSearchParams<{ id: string; [STAYS_PAGE.PARAM]?: string }>();
  const { id } = params;
  const { listed, readerId, feed, retry } = useInboxThread(id);
  const steps = useThreadSteps(id);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chat = useChatAskPlace(listed?.item);
  const feedAlone = useInboxFeedOn() && APP_SIDEBAR;
  const chatAgent = chat?.agentId;
  const chatMessage = chat?.message;
  const chatRoot = chat?.root;
  const chatKnown = chat?.known === true;

  // Note that the thread steps aside for its chat's thread in its place, so Back leads where the reader came from.
  useEffect(() => {
    if (chatAgent === undefined || chatMessage === undefined || !chatKnown) return;

    // Note that a message the threads read holds no thread of, a root no one answered yet or an older reply, opens as the root itself, whose page finds the thread a reply stands in.
    router.replace({
      pathname: onOwnTab(MANAGER_THREAD_ROUTE),
      params: { id: chatAgent, root: chatRoot ?? chatMessage, message: chatMessage },
    });
  }, [chatAgent, chatMessage, chatRoot, chatKnown]);

  // Note that a thread opened from an agent's own Inbox stays a page over it, since the tab's root holds no list of that agent's threads to select it in, as does every thread on an iPad while the feed stands alone in its page column (`InboxFeedPage`), which holds nothing to select it beside; a Manager's ask is handed nowhere, since it opens its chat's thread.
  const handing =
    params[STAYS_PAGE.PARAM] === STAYS_PAGE.PAGE || chat !== undefined || feedAlone
      ? undefined
      : id;

  const handed = useHandToSplit(SPLIT_TAB.INBOX, handing) && handing !== undefined;
  const rail = useSideRail();
  useSurfaceOpen(handed ? undefined : PRODUCT_SURFACE.THREAD, id);
  useOpenDrawnCount(handed ? undefined : PRODUCT_SURFACE.THREAD, listed !== undefined);

  return (
    <>
      {/* Note that the back button's words and the bar's first items stand from the stack's own declaration (`threadRouteBar`); a thread drawn names itself and hands the bar its live items, and one not drawn stands no name and its items dimmed. */}
      {listed !== undefined ? (
        <ThreadDetail listed={listed} readerId={readerId} place={{ inStack: true, steps }} />
      ) : (
        <>
          <Stack.Screen options={{ title: "" }} />
          {threadBar({ previous: undefined, next: undefined, menu: THREAD_MENU_DIMMED, rail })}
          <Screen>
            <ThreadNotDrawn feed={feed} onRetry={retry} />
          </Screen>
        </>
      )}
    </>
  );
}
