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
  INBOX_EARLIER_WORDS,
  INBOX_FEED_EMPTY,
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
  type InboxMessage,
  inboxThreadRunStart,
  inboxThreadWithOlder,
  inboxWaitsOn,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { threadActivity } from "@repo/features/ios-system-activity";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { managerAskMessage } from "@repo/features/manager-chat-ask";
import {
  heldThreadRootOf,
  rootOfThreadRead,
  threadRootOf,
} from "@repo/features/manager-chat-thread-read";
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
import {
  INBOX_FEED,
  type InboxFeed,
  selectManagerChat,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding, heldValue, standingHolds } from "@repo/host/held-read";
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
  ChipPullRequestsProvider,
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
  TRY_AGAIN_WORDS,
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
import { useManagerChatThread, useReadsThreadsApart, useShownAgent } from "../agents/use-agent.js";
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
import { useInboxFeed, useInboxFeedOn } from "../inbox/use-inbox-feed.js";
import type { InboxOlderPages } from "../inbox/use-inbox-older-pages.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import {
  pendingThreadFile,
  useThreadAnswer,
  useUndeliveredShown,
} from "../inbox/use-thread-answer.js";
import { type ThreadOlder, useThreadOlder } from "../inbox/use-thread-older.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import { useKeeping } from "../keeping.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { NotificationAsk } from "../notification-ask.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { useOpenLink } from "../open-link.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { TAB_ROOT_SEARCH, useListSearchField } from "../search-field.js";
import { SettingsBarButton, useRailSwitcher } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { releaseSplashForLanding } from "../splash.js";
import { TabColumns, useListOverEmptyPage, useShowSidebarAct } from "../split-columns.js";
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
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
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

const MANAGER_THREAD_ROUTE = "/tasks/agent/[id]/thread/[root]";

const INBOX_TITLE = IOS_PLACE_WORDS.INBOX;

const READING_THREAD = readingWords("the thread");

const notHeld = (): undefined => undefined;

const LIST_WORDS = {
  INBOX: {
    reading: READING_INBOX,
    notRead: INBOX_NOT_READ,
    search: SEARCH_INBOX,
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

const THREAD_NOT_FOUND = "This thread isn't in your inbox";

const SCOPE_LABEL = "Show";

const MORE = { label: "More", symbol: GLYPH.MORE } as const;

const SELECT_DONE = "Done";

const doNothing = (): void => undefined;

const PLAYED_LABEL = {
  [INBOX_MEDIA.VIDEO]: "Video",
  [INBOX_MEDIA.AUDIO]: "Sound clip",
} as const;

const STEP_WORDS = {
  PREVIOUS: APP_SHORTCUTS[APP_COMMAND.PREVIOUS_INBOX_ITEM].label,
  NEXT: APP_SHORTCUTS[APP_COMMAND.NEXT_INBOX_ITEM].label,
} as const;

const handedOrders = new Map<string, readonly string[]>();

const UNLISTED_AGENT = "Agent";

function newerAskMessages(item: InboxItem): ReadonlySet<string> {
  const newer = (item.thread ?? []).filter((each) => each.ask !== undefined && !knownAsk(each.ask));

  return new Set(newer.map((each) => each.id));
}

type InboxRowsProps = {
  readonly look: ListLook;
  readonly listed: readonly InboxListed<InboxAnyHolder>[];
  readonly runs: readonly InboxPinnedRun<InboxAnyHolder>[] | undefined;
  readonly readerId: string | undefined;
  readonly selected?: string | undefined;
  readonly onSelect: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onMark: (item: ListedRow, unread: boolean) => void;
  readonly remindMenu: (item: InboxFields) => RowSubmenu;
  readonly onResolve: (item: InboxFields) => void;
  readonly choosing?: RowChoosing | undefined;
  readonly scopes?: ListScopes | undefined;
  readonly empty?: ReactNode | undefined;
  readonly onChooseStart: (ids: readonly string[]) => void;
  readonly olderPages?: InboxOlderPages | undefined;
};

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
      {olderPages?.reading === true && listed.length > 0 ? (
        <LoadingRow words={READING_OLDER_INBOX} look={LOADING_ROW_LOOK.LIST_END} />
      ) : null}
    </RowList>
  );
}

function InboxRunSections({
  runs,
  onAtEnd,
  ...acts
}: InboxRowActs & {
  readonly runs: readonly InboxPinnedRun<InboxAnyHolder>[];
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  const { onFold } = useInboxRunFolds();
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

type InboxRowThread = {
  readonly item: ListedRow;
  readonly holder: InboxAnyHolder;
  readonly taskId: string | undefined;
  readonly workspaceId: TaskSummary["workspaceId"];
  readonly taskName: string;
  readonly taskStatus: TaskSummary["status"] | undefined;
  readonly managerFace: ManagerFace | undefined;
};

type InboxRowActs = {
  readonly readerId: string | undefined;
  readonly pictureOf: PictureOf;
  readonly onMark: (item: ListedRow, unread: boolean) => void;
  readonly remindMenu: (item: InboxFields) => RowSubmenu;
  readonly onResolve: (item: InboxFields) => void;
};

export function InboxItemRows({
  listed,
  onAtEnd,
  ...acts
}: InboxRowActs & {
  readonly listed: readonly InboxListed<InboxAnyHolder>[];
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  return (
    <RowForEach data={listed} keyOf={(each) => each.item.id} onAtEnd={onAtEnd}>
      {(each) => <InboxItemRow listed={each} {...acts} />}
    </RowForEach>
  );
}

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

type ActivityShown = Omit<ComponentProps<typeof ActivityRow>, "options" | "note">;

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

const READ_FOR_WHAT_IT_HOLDS: ReadonlySet<string> = new Set(["item", "managerFace"]);

function sameHolder(one: InboxAnyHolder, other: InboxAnyHolder): boolean {
  if ("task" in one) return "task" in other && one.task.id === other.task.id;

  return "agent" in other && one.agent.id === other.agent.id;
}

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

const InboxRow = memo(InboxRowView, sameInboxRow);

function InboxEmpty({
  show,
  search,
  searching,
  held,
  counts,
  onRetry,
  onShow,
  whose,
  words = LIST_WORDS.INBOX,
}: {
  readonly words?: ListWords;
  readonly show: InboxShow;
  readonly whose: InboxWhose;
  readonly search: string;
  readonly searching: boolean;
  readonly held: HeldStanding;
  readonly counts: InboxCounts;
  readonly onRetry: () => void;
  readonly onShow: (show: InboxShow) => void;
}) {
  if (held === HELD_STANDING.NEVER)
    return <EmptyState title={words.reading} symbol={words.glyph} loading />;

  if (held === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={words.notRead}
        symbol={GLYPH.FAILED}
        readFailed
        action={{ label: TRY_AGAIN_WORDS, onPress: onRetry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (search.trim() !== "") {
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

function dimmedWhile(dim: boolean, menu: BarMenu): BarMenu {
  return dim ? { ...menu, disabled: true } : menu;
}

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

function agentLabelOf(agent: ListedAgent | undefined): {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
} {
  return agent === undefined
    ? { name: UNLISTED_AGENT, harness: undefined, face: undefined }
    : { name: agentNameOf(agent), harness: providerOf(agent.model), face: agent.face };
}

function useAgentLabel(agentId: string): ReturnType<typeof agentLabelOf> {
  return agentLabelOf(useAgentRow(agentId));
}

type ThreadSteps = {
  readonly order: readonly string[];
  readonly previous?: string | undefined;
  readonly next?: string | undefined;
};

type ThreadPlace =
  | { readonly inStack: true; readonly steps: ThreadSteps }
  | {
      readonly inStack: false;
      readonly remindMenu: (item: InboxFields) => BarMenu;
      readonly onOpen: (id: string) => void;
    };

const THREAD_ROUTE = "inbox/[id]";

const THREAD_MENU_STANDING: BarMenu = { ...MORE, choices: [], actions: [] };

const THREAD_MENU_DIMMED: BarMenu = { ...THREAD_MENU_STANDING, disabled: true };

type ThreadBarItems = {
  readonly previous: (() => void) | undefined;
  readonly next: (() => void) | undefined;
  readonly menu: BarMenu;
  readonly rail: boolean;
};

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

export function threadRouteBar(rail: boolean) {
  return (
    <Stack.Screen name={THREAD_ROUTE} options={{ headerBackTitle: INBOX_TITLE, title: "" }}>
      {threadBar({ previous: doNothing, next: doNothing, menu: THREAD_MENU_STANDING, rail })}
    </Stack.Screen>
  );
}

/**
 * The line under a thread's first message where its earlier messages stand,
 * as the panel's says it: none where the thread carries every message it
 * holds, and its words gone once every earlier
 * message is read, the first message still standing alone.
 */
function olderLine(
  older: ThreadOlder,
  carried: readonly InboxMessage[],
): ComponentProps<typeof ThreadPage>["older"] {
  if (older.load === undefined && older.messages.length === 0 && !older.failed) return undefined;

  return {
    words: older.failed
      ? INBOX_EARLIER_WORDS.EARLIER_NOT_READ
      : older.load === undefined
        ? undefined
        : older.loading
          ? INBOX_EARLIER_WORDS.READING_EARLIER
          : INBOX_EARLIER_WORDS.EARLIER_MESSAGES,
    failed: older.failed,
    from: inboxThreadRunStart(carried)?.id,
    onShown: older.load ?? doNothing,
    onRetry: older.retry,
  };
}

const NO_MESSAGES: readonly InboxMessage[] = [];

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
  const { holder, item: carriedItem } = listed;
  const workspaceId = holderWorkspaceId(holder);
  const carried = carriedItem.thread ?? NO_MESSAGES;
  const older = useThreadOlder(carriedItem.id, workspaceId, carried);

  // Note that the earlier messages read are laid among those the item carries by the thread's order, so every part of the page reads the thread as one and none drawn moves.
  const item = useMemo(
    () =>
      older.messages.length === 0
        ? carriedItem
        : { ...carriedItem, thread: inboxThreadWithOlder(carried, older.messages) },
    [carriedItem, carried, older.messages],
  );

  const title = cardTitle(item.title, useTitleLinkNames(item.title));
  const task = holderTask(holder);
  const openLink = useOpenLink(workspaceId);
  const { name: agentName, harness, face: agentFace } = agentLabelOf(useShownAgent(item.agentId));
  const pictureOf = useMemberPictures();
  const agentMark = useChipMarkOf()({ kind: ENTITY_KIND.AGENT, agentId: item.agentId });

  const writerManager =
    agentMark?.kind === CHIP_MARK.MANAGER
      ? { face: agentMark.face, working: agentMark.working }
      : undefined;

  const undelivered = useUndeliveredShown(item);

  const messages = useMemo(
    () => inboxThreadMessages(undelivered.item, agentName, readerId),
    [undelivered.item, agentName, readerId],
  );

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

  useLiveFollow(workspaceId, (id) =>
    hostActs[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }),
  );

  const memberFace = useMemberFaces(workspaceId);

  const events = useMemo(
    () =>
      inboxThreadEventsShown(item, {
        agentName,
        readerId,
        memberName: (userId) => memberFace(userId)?.name,
      }),
    [item, agentName, readerId, memberFace],
  );

  const media = useMemo(
    () => [...messagesMedia(messages), ...openAskMedia(item)],
    [messages, item],
  );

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

  const openThreadOnWeb = useOpenThreadOnWeb(workspaceId);
  const openOnWeb = () => openThreadOnWeb({ taskId: task?.id, itemId: item.id });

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
  const writerOpen = useWriterOpen();

  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;

    return () => {
      shown.current = false;
    };
  }, []);

  const navigation = useNavigation();
  const { [STAYS_PAGE.PARAM]: stays } = useLocalSearchParams<{ [STAYS_PAGE.PARAM]?: string }>();

  const threadRoute = (id: string) => {
    const pathname = onOwnTab(`/inbox/${encodeURIComponent(id)}`);

    return stays === undefined ? pathname : { pathname, params: { [STAYS_PAGE.PARAM]: stays } };
  };

  const openStarted = (id: string) => {
    if (!shown.current || !navigation.isFocused()) return;

    if (place.inStack) router.replace(threadRoute(id));
    else place.onOpen(id);
  };

  const stepTo = (id: string | undefined) => {
    if (id === undefined || !place.inStack) return;
    handedOrders.set(id, place.steps.order);
    router.replace(threadRoute(id));
  };

  const stepOf = (id: string | undefined) => (id === undefined ? undefined : () => stepTo(id));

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
  const acts = threadActs(item, answer, doors);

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

  const root = carried[0];
  const whole = listed.reading !== true && carried.length <= INBOX_BOUNDS.MAX_MESSAGES_READ;

  const replies =
    whole && root !== undefined ? { root: root.id, count: carried.length - 1 } : undefined;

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

  const pictureSource = (written: string): PictureRef | null | undefined => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    return named === undefined || named.itemId !== item.id ? written : sourceOf(named.attachmentId);
  };

  const pictureSize = (written: string): ImageDimensions | undefined => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    return named === undefined || named.itemId !== item.id
      ? undefined
      : (pictureSizes.get(named.attachmentId) ?? drawnSizes.get(named.attachmentId));
  };

  const retryPicture = (written: string) => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    if (named !== undefined && named.itemId === item.id) retry(named.attachmentId);
  };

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

  const linkStanding = useLinkStandings(
    messageWords,
    holderRepository(holder),
    workspaces.find((each) => each.id === workspaceId),
  );

  const chipPullRequests = useChipPullRequests(task?.id);

  const openOptionPage = useOpenOptionPage(workspaceId, openLink);

  const askDoors: OptionMediaDoors = {
    source: sourceOf,
    retry,
    openPage: openOptionPage,
    openLink,
    openVideoElsewhere: openOnWeb,
    repository: holderRepository(holder),
  };

  // Note that a chip naming a pull request one of the thread's task's agents opened lifts what the task's row holds of it, its checks among them.
  const withPictures = (node: ReactNode) => (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>{node}</ChipPullRequestsProvider>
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
      older={olderLine(older, carried)}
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

  const pathInBar = APP_SIDEBAR && regular;

  return withPictures(
    <>
      <Stack.Screen
        options={{
          title: pathInBar ? path.join(PATH_PART) : title,
          headerTitleStyle: pathInBar
            ? { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED }
            : { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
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

function ThreadNotDrawn({
  feed,
  onRetry,
}: {
  readonly feed: InboxFeed;
  readonly onRetry: () => void;
}) {
  if (feed === INBOX_FEED.READING)
    return <EmptyState title={READING_INBOX} symbol={GLYPH.INBOX} loading />;

  if (feed === INBOX_FEED.FAILED) {
    return (
      <EmptyState
        title={INBOX_NOT_READ}
        symbol={GLYPH.FAILED}
        readFailed
        action={{ label: TRY_AGAIN_WORDS, onPress: onRetry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  return <EmptyState title={THREAD_NOT_FOUND} symbol={GLYPH.NOT_FOUND} />;
}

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

type InboxHeld = {
  readonly agent?: string | undefined;
  readonly search: string;
  readonly setSearch: (search: string) => void;
  readonly remind: ReturnType<typeof useRemind>;
  readonly scope: InboxScope;
  readonly feedList: FeedListChoice;
};

function useInboxLandingDrawn(listed: boolean, held: HeldStanding): void {
  const drawn = listed || held !== HELD_STANDING.NEVER;

  useEffect(() => {
    if (drawn) releaseSplashForLanding();
  }, [drawn]);
  useEffect(() => releaseSplashForLanding, []);
}

function useInboxScreen(
  { agent, search, setSearch, remind, scope }: InboxHeld,
  look: ScopeLook,
  chosen?: string | undefined,
) {
  const { show, choose } = scope;
  const addressed = useInboxWhose();
  const pinned = useInboxPinnedFirst();
  const { whose } = addressed;
  const runs = agent === undefined ? pinned : undefined;

  const listing = useInboxListing({
    show,
    search,
    chosen,
    pinnedFirst: runs?.pinnedFirst === true,
    whose,
    agent,
    readsOlder: agent === undefined,
    searchPlace: agent === undefined ? INBOX_SEARCH_PLACE.INBOX : undefined,
  });

  useAppReadyCount(listing.listed.length > 0 || standingHolds(listing.held));
  useInboxLandingDrawn(listing.listed.length > 0, listing.held);
  const acts = useInboxActs();
  const scopes = scopeSegments(show, choose, look);
  const selecting = useInboxChoosing();

  const menu = moreMenu(viewEntries(show, addressed, runs), listing.listed, acts.markAll, {
    listed: listing.listed.length > 0,
    onSelect: selecting.start,
  });

  const picked = selecting.choosing.on ? selecting.choosing.chosen : [];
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
        all: (pickedItems.length === rows.length && pickedItems.length > 0
          ? { label: SELECTION_WORDS.DESELECT_ALL, onPress: () => selecting.choose([]) }
          : {
              label: SELECTION_WORDS.SELECT_ALL,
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
  const railSwitcher = useRailSwitcher(switcher);
  const compose = useComposeAction();
  const pageLead = useShowSidebarAct();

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
  const words = heading === undefined ? LIST_WORDS.INBOX : LIST_WORDS.AGENT_INBOX;
  useOpenDrawnCount(
    held.agent === undefined ? undefined : PRODUCT_SURFACE.INBOX,
    listing.listed.length > 0,
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: choosing?.title ?? heading?.title ?? INBOX_TITLE,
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
      {heading === undefined || choosing !== undefined ? null : (
        <StackSubtitle
          words={INBOX_TITLE}
          leading={regular}
          face={{
            title: heading.title,
            face: heading.face,
            harness: heading.harness,
            working: false,
          }}
        />
      )}
      {choosing !== undefined ? (
        <Stack.Toolbar placement="left">
          {pageLead === undefined ? null : (
            <Stack.Toolbar.Button
              {...(pageLead.symbol === undefined ? {} : { icon: glyphSymbol(pageLead.symbol) })}
              tintColor={colors.TEXT}
              accessibilityLabel={pageLead.label}
              onPress={pageLead.onPress}
            >
              {pageLead.label}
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
        {choosing === undefined && held.agent === undefined ? railSwitcher : null}
        {choosing !== undefined ? (
          <Stack.Toolbar.Button variant="plain" onPress={choosing.done.onPress}>
            {choosing.done.label}
          </Stack.Toolbar.Button>
        ) : (
          stackBarMenu(menu, rail)
        )}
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
          <Stack.Toolbar.Spacer />
          {choosing.acts.map((act) =>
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
      <NewTaskFloats floats={choosing === undefined && held.agent === undefined}>
        <Screen>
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
                  held={listing.held}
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
            held={listing.held}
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
    bar:
      choosing === undefined
        ? {
            title: INBOX_TITLE,
            menu,
            search: { placeholder: SEARCH_INBOX, text: search, onChange: setSearch },
          }
        : {
            title: choosing.title,
            lead: [choosing.all],
            action: choosing.done,
            foot: choosing.acts,
          },
  };
}

function InboxSplitScreen({
  selected,
  select,
  held,
}: {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly held: InboxHeld;
}) {
  const screen = useInboxScreen(held, SCOPE_LOOK.MENU, selected);
  const { listing, remind } = screen;

  useSurfaceOpen(selected === undefined ? undefined : PRODUCT_SURFACE.THREAD, selected);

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

  useListOverEmptyPage(APP_SIDEBAR && selected === undefined);

  const detailBar = selected === undefined ? { acts: NO_THREAD_ACTS } : undefined;

  const first = useListColumn(list);
  const firstDetailBar = useDetailColumnBar(detailBar);
  const build = useSplitBuild();

  return (
    <>
      {APP_SIDEBAR ? null : <Stack.Screen options={{ headerShown: false, title: INBOX_TITLE }} />}
      <TabColumns build={build} {...first} detail={detail} detailBar={firstDetailBar} />
    </>
  );
}

const FEED_LIST_WORDS = {
  LABEL: "Show",
  [FEED_LIST.NEEDS_YOU]: "Needs you",
  [FEED_LIST.UNREAD]: "Unread",
  [FEED_LIST.ALL]: "All",
} as const;

function showUnreadWords(count: number): string {
  return `Show unread (${count})`;
}

function useInboxFeedScreen(held: InboxHeld, look: ScopeLook) {
  const { list, chooseList } = held.feedList;
  const shown = useInboxFeed(list);
  const acts = useInboxActs();
  const hostActs = useHostActs();

  useAppReadyCount(shown.held > 0 || standingHolds(shown.inbox));
  useInboxLandingDrawn(shown.held > 0, shown.inbox);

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

function FeedEmpty({ screen }: { readonly screen: ReturnType<typeof useInboxFeedScreen> }) {
  const { standing, retry } = screen.shown;
  const needsYou = screen.list === FEED_LIST.NEEDS_YOU;
  const words = LIST_WORDS.INBOX;

  if (standing === HELD_STANDING.NEVER)
    return <EmptyState title={words.reading} symbol={words.glyph} loading />;

  if (standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={words.notRead}
        symbol={GLYPH.FAILED}
        readFailed
        action={{
          label: TRY_AGAIN_WORDS,
          onPress: retry,
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    );
  }

  // Note that a feed standing empty while its older Manager threads failed to read offers them again, since nothing else on it would.
  if (screen.shown.retryOlder !== undefined) {
    return (
      <EmptyState
        title={words.notRead}
        symbol={GLYPH.FAILED}
        readFailed
        action={{
          label: TRY_AGAIN_WORDS,
          onPress: screen.shown.retryOlder,
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    );
  }

  if (needsYou) {
    const { unreads } = screen.shown;

    return (
      <EmptyState
        title={INBOX_FEED_EMPTY.CAUGHT_UP}
        symbol={GLYPH.MARK_ALL_READ}
        action={
          unreads === 0
            ? { label: INBOX_FEED_EMPTY.SHOW_ALL, onPress: () => screen.chooseList(FEED_LIST.ALL) }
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
      title={
        screen.list === FEED_LIST.UNREAD
          ? INBOX_FEED_EMPTY.NOTHING_UNREAD
          : INBOX_FEED_EMPTY.NOTHING
      }
      symbol={words.glyph}
    />
  );
}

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
      onAtEnd={shown.onAtEnd}
    />
  );
}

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

function InboxFeedStack({ held }: { readonly held: InboxHeld }) {
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const rail = useSideRail();
  const compose = useComposeAction();
  const screen = useInboxFeedScreen(held, SCOPE_LOOK.SEGMENTED);
  const open = useFeedPush(screen);

  return (
    <>
      <Stack.Screen options={{ title: INBOX_TITLE, headerLargeTitleEnabled: true }} />
      <SettingsBarButton switcher={switcher} />
      <Stack.Toolbar placement="right">
        {railSwitcher}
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

function InboxFeedPage({ held }: { readonly held: InboxHeld }) {
  const screen = useInboxFeedScreen(held, SCOPE_LOOK.SEGMENTED);
  const open = useFeedPush(screen);
  const compose = useComposeAction();
  const showSidebar = useShowSidebarAct();
  const lead = showSidebar === undefined ? [compose] : [showSidebar, compose];

  return (
    <>
      <StackColumnBar bar={{ title: INBOX_TITLE, menu: screen.menu, lead }} />
      <Screen>{feedView(screen, held, open)}</Screen>
    </>
  );
}

function InboxFeedSplitScreen({
  selected,
  select,
  held,
}: {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly held: InboxHeld;
}) {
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

function useThreadSteps(id: string): ThreadSteps {
  const { show } = useInboxScope();
  const { whose } = useInboxWhose();
  const { pinnedFirst } = useInboxPinnedFirst();
  const [handed] = useState(() => handedOrders.get(id));
  const ordered = handed?.includes(id) === true;

  const listing = useInboxListing({
    show: ordered ? INBOX_SHOW.NEEDS_ME : show,
    search: "",
    pinnedFirst,
    whose,
  });

  useEffect(() => {
    handedOrders.delete(id);
  }, [id]);

  const order = ordered && handed !== undefined ? handed : listing.shown.map(({ item }) => item.id);

  const at = order.indexOf(id);

  return at < 0 ? { order } : { order, previous: order[at - 1], next: order[at + 1] };
}

export function InboxListScreen() {
  const shared = useContext(InboxHeldContext);

  return shared === undefined ? <InboxOwnRoot /> : <InboxLayouts held={shared} />;
}

function InboxOwnRoot() {
  const held = useInboxHeld();

  return (
    <>
      <InboxLayouts held={held} />
      {held.remind.sheet}
    </>
  );
}

function InboxLayouts({ held }: { readonly held: InboxHeld }) {
  const sizeClass = useWindowSizeClass();
  const feedOn = useInboxFeedOn();
  const feedAlone = feedOn && APP_SIDEBAR && sizeClass === WINDOW_SIZE_CLASS.REGULAR;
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

function useInboxHeld(agent?: string): InboxHeld {
  const [search, setSearch] = useState("");
  const feedList = useFeedList();
  const remind = useRemind();
  const scope = useInboxScope();

  return { agent, search, setSearch, remind, scope, feedList };
}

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

const InboxHeldContext = createContext<InboxHeld | undefined>(undefined);

export function InboxHeldProvider({ children }: { readonly children: ReactNode }) {
  const held = useInboxHeld();

  return (
    <InboxHeldContext value={held}>
      {children}
      {held.remind.sheet}
    </InboxHeldContext>
  );
}

export function InboxListColumn() {
  const held = useContext(InboxHeldContext);
  const selected = useSplitPicked(SPLIT_TAB.INBOX);
  const pick = usePickInPlace(SPLIT_TAB.INBOX);
  const feedOn = useInboxFeedOn();

  if (held === undefined) throw new Error("An iPad's Inbox list stands under InboxHeldProvider.");

  return feedOn ? null : <InboxRowsColumn held={held} selected={selected} pick={pick} />;
}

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

type ChatAskPlace = {
  readonly agentId: string;
  readonly message: string;
  readonly root: string | undefined;
  readonly placed: boolean;
};

function useChatAskPlace(item: InboxFields | undefined): ChatAskPlace | undefined {
  const agent = useAgentRow(item?.agentId ?? "");
  const message = item === undefined ? undefined : managerAskMessage(item, agent?.kind);
  const { page } = useManagerThreads(message !== undefined);
  const apart = useReadsThreadsApart();
  const agentId = item?.agentId ?? "";

  const chatSelect = useMemo(
    () => (apart ? selectManagerChat(agentId) : notHeld),
    [apart, agentId],
  );

  const chatHeld = useQuery({ ...appStateQuery, select: chatSelect }).data?.rows?.messages;

  const listed =
    message === undefined
      ? undefined
      : (threadRootOf(page?.threads, agentId, message) ??
        (page?.threads.some((each) => each.agentId === agentId && each.rootId === message)
          ? message
          : undefined) ??
        (apart ? heldThreadRootOf(chatHeld, message) : undefined));

  const seeking = apart && message !== undefined && listed === undefined;
  const sought = useManagerChatThread(agentId, seeking ? message : undefined);
  const soughtRoot = rootOfThreadRead(heldValue(sought));

  if (item === undefined || message === undefined) return undefined;

  return {
    agentId: item.agentId,
    message,
    root: listed ?? soughtRoot,
    placed:
      !seeking ||
      soughtRoot !== undefined ||
      sought.standing === HELD_STANDING.LIVE ||
      sought.standing === HELD_STANDING.NEVER_FAILED,
  };
}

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
  const chatPlaced = chat?.placed === true;
  const steppedAside = useRef(false);

  useEffect(() => {
    if (chatAgent === undefined || chatMessage === undefined || !chatPlaced || steppedAside.current)
      return;
    steppedAside.current = true;

    router.replace({
      pathname: onOwnTab(MANAGER_THREAD_ROUTE),
      params: { id: chatAgent, root: chatRoot ?? chatMessage, message: chatMessage },
    });
  }, [chatAgent, chatMessage, chatRoot, chatPlaced]);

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
      {listed !== undefined && (chat === undefined || chat.placed) ? (
        <ThreadDetail listed={listed} readerId={readerId} place={{ inStack: true, steps }} />
      ) : (
        <>
          <Stack.Screen options={{ title: "" }} />
          {threadBar({ previous: undefined, next: undefined, menu: THREAD_MENU_DIMMED, rail })}
          <Screen>
            {chat === undefined || chat.placed ? (
              <ThreadNotDrawn feed={feed} onRetry={retry} />
            ) : (
              <EmptyState title={READING_THREAD} symbol={GLYPH.THREAD} loading />
            )}
          </Screen>
        </>
      )}
    </>
  );
}
