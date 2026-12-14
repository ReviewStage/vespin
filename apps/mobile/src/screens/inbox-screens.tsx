import { slackAvatarUrl } from "@repo/features/account-picture";
import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_LANDING, PRODUCT_PICTURE_KIND, PRODUCT_SURFACE } from "@repo/features/analytics";
import { catchUpOnWords } from "@repo/features/catch-up-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { ImageDimensions } from "@repo/features/image-signature";
import { NEWER_APP_ASK, RESOLVE } from "@repo/features/inbox-ask-words";
import { inboxAttachmentOf, inboxPictureDestination } from "@repo/features/inbox-attachment-link";
import { deckWaiting } from "@repo/features/inbox-deck-model";
import {
  type InboxFields,
  inboxDigestThread,
  inboxRowOf,
  type InboxRow as ListedRow,
} from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import {
  FEED_ENTRY,
  FEED_SECTION,
  FEED_SECTIONS_OPEN_AT_FIRST,
  type FeedSection,
  feedNeedsYouCount,
  feedUnreadCount,
  INBOX_FEED_WORDS,
  waitingOnWords,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  holderTask,
  holderWorkspaceId,
  INBOX_EARLIER_WORDS,
  INBOX_FEED_EMPTY,
  INBOX_MEDIA,
  INBOX_NOT_READ,
  INBOX_READ_MARK,
  INBOX_SETTLED_STANDING,
  INBOX_SHOW,
  type InboxAnyHolder,
  type InboxDecideAsk,
  type InboxListed,
  inboxActivity,
  inboxMemberName,
  inboxSettledStanding,
  inboxThreadEventsShown,
  inboxThreadMessages,
  isDone,
  isUnread,
  knownAsk,
  READING_INBOX,
} from "@repo/features/inbox-list-model";
import {
  inboxAnsweredAsks,
  inboxAnsweredInWords,
  inboxAnsweredMarks,
  inboxResolvedNoteAsks,
  inboxSetAsideAsks,
  shownSettledAnswer,
  threadResolvedAsk,
} from "@repo/features/inbox-settled-asks";
import {
  INBOX_BOUNDS,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  inboxThreadRunStart,
  inboxThreadWithOlder,
  inboxWaitsOn,
  openAskOf,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { IOS_CATCH_UP_ROUTE, iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import {
  ACTIVITY_SCOPE,
  ACTIVITY_SCOPE_ORDER,
  ACTIVITY_SCOPE_WORDS,
  IOS_PLACE_WORDS,
} from "@repo/features/ios-place-words";
import { threadActivity } from "@repo/features/ios-system-activity";
import type { LaterThread } from "@repo/features/later-model";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  chatAskOf,
  inboxNoteSaid,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import {
  heldThreadRootOf,
  rootOfThreadRead,
  threadRootOf,
} from "@repo/features/manager-chat-thread-read";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_VIEW, MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { storedTitle } from "@repo/features/plain-words";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import { setupItemAsked } from "@repo/features/setup-card-model";
import type { TaskSummary } from "@repo/features/task-wire";
import {
  loadingWords,
  noSelectionWords,
  PATH_OPENS,
  readFailedWords,
  TERM,
} from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  INBOX_FEED,
  type InboxFeed,
  selectManagerChat,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue, standingHolds } from "@repo/host/held-read";
import { INBOX_VIEW, type InboxView } from "@repo/settings/inbox-view";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  ActivityRow,
  agentLead,
  BAR_TITLE,
  type BarFootItem,
  type BarMenu,
  BUTTON_LOOK,
  CHIP_MARK,
  ChipPullRequestsProvider,
  EmptyState,
  type FeedListSection,
  GLYPH,
  GlassDock,
  glyphSymbol,
  HeldAsk,
  isBarMenu,
  type ListScopes,
  type MarkdownVideo,
  menuWithout,
  NewerAskCard,
  NoSelection,
  type OptionMediaDoors,
  PATH_PART,
  type PictureRef,
  previewMessages,
  ROW_ACTION_TONE,
  RowForEach,
  type RowSubmenu,
  Screen,
  SettledAskCard,
  StackSubtitle,
  type ThreadEvent,
  type ThreadMessage,
  ThreadPage,
  TRY_AGAIN_WORDS,
  taskLead,
  threadPreview,
  useChipMarkOf,
  useColors,
  useMinute,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Equal, Struct } from "effect";
import { Stack, useIsFocused, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import {
  type ComponentProps,
  type ComponentType,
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
import { type ManagerViews, ManagerViewsSwitch } from "../agents/manager-views.js";
import { useClaimThreadBox } from "../agents/thread-box-claims.js";
import { useManagerChatThread, useShownAgent } from "../agents/use-agent.js";
import { useAppReadyCount } from "../app-ready.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import {
  type ActivityChoice,
  useActivityScope,
  useInboxPinnedFirst,
  useInboxScope,
  useInboxWhose,
} from "../inbox/inbox-view-choices.js";
import { inboxViewMenu, useInboxViewChoice } from "../inbox/inbox-view-menu.js";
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
import { type InboxFeedRead, type PhoneFeedEntry, useInboxFeed } from "../inbox/use-inbox-feed.js";
import { useItemReactions } from "../inbox/use-item-marks.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import {
  pendingThreadFile,
  type ThreadAnswer,
  useThreadAnswer,
  useUndeliveredShown,
} from "../inbox/use-thread-answer.js";
import { type ThreadOlder, useThreadOlder } from "../inbox/use-thread-older.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import { useKeeping } from "../keeping.js";
import { type Later, useLater } from "../later/use-later.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { useOpenLink } from "../open-link.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { TitledBarLead, useRailSwitcher } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { TabColumns, useShowSidebarAct } from "../split-columns.js";
import { SPLIT_TAB, STAYS_PAGE, useHandToSplit, useSplitSelection } from "../split-route.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { StackColumnBar, stackAct } from "../stack-column-bar.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
import { useLinkStandings } from "../tasks/use-link-standings.js";
import { PicturesProvider } from "../use-pictures.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { useDetailColumnBar, useListColumn, useSplitBuild } from "./app-sidebar.js";
import {
  type AskSeen,
  answeredParts,
  askCardMedia,
  HeldAskCard,
  NO_THREAD_ACTS,
  ThreadComposer,
  threadActs,
  threadAsking,
  threadMenu,
  undeliveredOf,
} from "./inbox-ask.js";
import { InboxFeedList } from "./inbox-feed.js";
import { InboxPriorityList } from "./inbox-priority.js";
import { useRemind } from "./inbox-remind.js";
import { LaterList } from "./later-screens.js";

const MANAGER_THREAD_ROUTE = "/agents/[id]/thread/[root]";

const OPENED_FROM = { PARAM: "from", LIST: "list" } as const;

type InboxThreadParams = {
  readonly [OPENED_FROM.PARAM]: typeof OPENED_FROM.LIST;
  readonly [STAYS_PAGE.PARAM]?: string;
};

function listOpenParams(stays: string | undefined): InboxThreadParams {
  return stays === undefined
    ? { [OPENED_FROM.PARAM]: OPENED_FROM.LIST }
    : { [OPENED_FROM.PARAM]: OPENED_FROM.LIST, [STAYS_PAGE.PARAM]: stays };
}

const INBOX_TITLE = APP_SIDEBAR ? IOS_PLACE_WORDS.ACTIVITY : IOS_PLACE_WORDS.INBOX;

const AGENT_INBOX_TITLE = MANAGER_VIEW_WORDS[MANAGER_VIEW.INBOX];

const READING_THREAD = loadingWords("the thread");

const FEED_WORDS = {
  reading: READING_INBOX,
  notRead: INBOX_NOT_READ,
  glyph: GLYPH.ACTIVITY,
} as const;

const THREAD_NOT_FOUND = "This thread isn't in your inbox";

const MORE = { label: "More", symbol: GLYPH.MORE } as const;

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
  readonly laterMenu: (item: LaterThread) => RowSubmenu;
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
  laterMenu,
  onResolve,
}: InboxRowActs & InboxRowThread) {
  const unread = isUnread(item);
  const waitsOn = inboxWaitsOn(item);
  const { name: agentName, harness } = useAgentLabel(item.agentId);
  const links = useRowLinkNames(item);
  const title = storedTitle(item.title, links);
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
  const slackAuthor = by.agent ? undefined : by.slackAuthor;
  const slackPicture = slackAvatarUrl(slackAuthor?.picture);

  const shown: ActivityShown = {
    id: item.id,
    who: by.agent ? agentName : (slackAuthor?.name ?? inboxMemberName(member, readerId)),
    did: activity.did,
    face: by.agent
      ? { agent: true, harness, manager: managerFace }
      : {
          agent: false,
          person:
            slackAuthor === undefined
              ? {
                  name: member?.name ?? inboxMemberName(member, readerId),
                  id: member?.userId,
                  picture: member === undefined ? undefined : pictureOf(member.userId),
                }
              : { name: slackAuthor.name, id: undefined, picture: slackPicture },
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
    trailingActions: [...resolve, laterMenu(item)],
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
      [mark, laterMenu(item), ...resolve],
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

function agentLabelOf(agent: ListedAgent | undefined): {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
} {
  return agent === undefined
    ? { name: UNLISTED_AGENT, harness: undefined, face: undefined }
    : { name: agentNameOf(agent), harness: providerOf(agent.model), face: agent.face };
}

export function useAgentLabel(agentId: string): ReturnType<typeof agentLabelOf> {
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

export function olderLine(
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

export function useThreadDrawn(
  listed: InboxThreadHeld,
  readerId: string | undefined,
  answer: ThreadAnswer,
  seen?: AskSeen,
) {
  const { holder, item: carriedItem } = listed;
  const workspaceId = holderWorkspaceId(holder);
  const carried = carriedItem.thread ?? NO_MESSAGES;
  const older = useThreadOlder(carriedItem.id, workspaceId, carried);

  const item = useMemo(
    () =>
      older.messages.length === 0
        ? carriedItem
        : { ...carriedItem, thread: inboxThreadWithOlder(carried, older.messages) },
    [carriedItem, carried, older.messages],
  );

  useClaimThreadBox(item.agentId, item.id);
  const title = storedTitle(item.title, useTitleLinkNames(item.title));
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
      inWords: inboxAnsweredInWords(thread),
      resolvedNotes: inboxResolvedNoteAsks(undelivered.item, thread),
      marked: inboxAnsweredMarks(thread),
      setAside: inboxSetAsideAsks(thread),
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

  const noteSaid = useMemo(() => inboxNoteSaid(item), [item]);

  const media = useMemo(
    () => [...messagesMedia(messages), ...askCardMedia(item)],
    [messages, item],
  );

  const drawnPlayed = useMemo(
    () =>
      new Map(
        messages.flatMap((message) =>
          message.drawn.flatMap(({ kind, attachmentId, marks }) =>
            kind === INBOX_MEDIA.VIDEO || kind === INBOX_MEDIA.AUDIO
              ? [[attachmentId, { kind, marks }] as const]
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
  const writerOpen = useWriterOpen();
  const later = useLater();
  const reacting = useItemReactions(item.id, item.agentId);

  const root = carried[0];
  const whole = listed.reading !== true && carried.length <= INBOX_BOUNDS.MAX_MESSAGES_READ;

  const replies =
    whole && root !== undefined ? { root: root.id, count: carried.length - 1 } : undefined;

  const undeliveredLines = new Map(undelivered.lines.map((line) => [line.key, line]));

  const openOptionPage = useOpenOptionPage(workspaceId, openLink);

  const askDoors: OptionMediaDoors = {
    source: sourceOf,
    retry,
    openPage: openOptionPage,
    openLink,
    openVideoElsewhere: openOnWeb,
    repository: holderRepository(holder),
  };

  const askLinks = { repository: holderRepository(holder), openLink };
  const askTitle = storedTitle(item.title);
  const itemThread = item.thread ?? [];

  const eventsOf = (at: number): readonly ThreadEvent[] | undefined =>
    events.get(at)?.map((event) => {
      const resolved = threadResolvedAsk(itemThread, event.key);

      return {
        ...event,
        who: event.who.agent
          ? { ...event.who, harness, manager: writerManager }
          : { ...event.who, picture: pictureOf(event.who.id) },
        ...(resolved === undefined
          ? undefined
          : {
              ask: (
                <SettledAskCard
                  ask={resolved}
                  draft={EMPTY_INBOX_DRAFT}
                  title={askTitle}
                  links={askLinks}
                  doors={askDoors}
                  folded
                />
              ),
            }),
      };
    });

  const persisted = new Set(itemThread.map((message) => message.id));

  const marksOf = (id: string): Pick<ThreadMessage, "menu" | "reminded" | "reactions"> => {
    if (!persisted.has(id)) return {};
    const subject = { kind: LATER_SUBJECT.MESSAGE, itemId: item.id, messageId: id };
    const offered = reacting.offersOf(id);

    return {
      menu: [...offered.groups, later.messageGroup(subject)],
      reminded: later.marked(subject),
      reactions: offered.reactions,
    };
  };

  const chatAsk = chatAskOf(item, readerId);
  const setup = setupItemAsked(item);

  const otherAskedId =
    chatAsk?.kind === CHAT_ASK.OTHER && setup === undefined
      ? openAskOf(itemThread)?.message.id
      : undefined;

  const drawn: readonly ThreadMessage[] = messages.map((message, index) => {
    const shownAnswer = shownSettledAnswer(
      settledAsks.answered.get(message.id),
      settledAsks.inWords.get(message.id),
      settledAsks.resolvedNotes.get(message.id),
    );

    const otherAsk =
      chatAsk?.kind === CHAT_ASK.OTHER && message.id === otherAskedId ? chatAsk : undefined;

    const setAside = settledAsks.setAside.get(message.id);
    const newer = newerAsks.has(message.id);

    return {
      ...message,
      settles: noteSaid.get(message.id),
      after: eventsOf(index),
      ...answeredParts(message, shownAnswer, { title: askTitle, links: askLinks, doors: askDoors }),
      held:
        otherAsk !== undefined ? (
          <HeldAsk
            card={
              <SettledAskCard
                ask={otherAsk.ask}
                draft={EMPTY_INBOX_DRAFT}
                title={askTitle}
                links={askLinks}
                doors={askDoors}
              />
            }
            waiting={waitingOnWords(otherAsk.waitsOn.name)}
          />
        ) : setAside !== undefined ? (
          <HeldAskCard ask={setAside} title={askTitle} links={askLinks} doors={askDoors} />
        ) : newer ? (
          <NewerAskCard words={NEWER_APP_ASK} />
        ) : undefined,
      settled: settledAsks.marked.has(message.id) ? INBOX_SETTLED_STANDING.ANSWERED : undefined,
      undelivered: undeliveredOf(undeliveredLines.get(message.id), answer),
      writer: {
        ...message.writer,
        id: message.writer.agent ? undefined : message.writer.userId,
        picture: message.writer.agent
          ? undefined
          : (message.writer.slackPicture ?? pictureOf(message.writer.userId)),
        harness: message.writer.agent ? harness : undefined,
        manager: message.writer.agent ? writerManager : undefined,
        onOpen: writerOpen(item.agentId, message.writer),
      },
      ...messageFiles(message, threadFiles, openOnWeb),
      ...marksOf(message.id),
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
    const entry = named?.itemId === item.id ? drawnPlayed.get(named.attachmentId) : undefined;

    if (named === undefined || entry === undefined) return undefined;

    return {
      source: sourceOf(named.attachmentId),
      label: PLAYED_LABEL[entry.kind],
      audio: entry.kind === INBOX_MEDIA.AUDIO,
      ...(entry.marks === undefined ? undefined : { marks: entry.marks }),
      onOpenElsewhere: openOnWeb,
      onRetry: () => retry(named.attachmentId),
    };
  };

  const messageWords = useMemo(() => messages.map((message) => message.words), [messages]);

  const linkStanding = useLinkStandings(
    messageWords,
    holderRepository(holder),
    workspaces.find((each) => each.id === workspaceId),
  );

  const chipPullRequests = useChipPullRequests(task?.id);

  const otherAsk = chatAsk?.kind === CHAT_ASK.OTHER;
  const threadAsk = threadAsking(item, answer, askDoors, seen, otherAsk);
  const composes = setup === undefined;

  const asking = messages.some((message) => message.id === threadAsk?.messageId)
    ? threadAsk
    : undefined;

  const withPictures = (node: ReactNode) => (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>{node}</ChipPullRequestsProvider>
    </PicturesProvider>
  );

  return {
    item,
    holder,
    workspaceId,
    task,
    title,
    agentName,
    harness,
    agentFace,
    carried,
    older,
    workspaceStep,
    openOnWeb,
    later,
    reacting,
    replies,
    opening: eventsOf(-1),
    messages: drawn,
    drawing: {
      repository: holderRepository(holder),
      onOpenLink: openLink,
      pictureSource,
      pictureSize,
      onRetryPicture: retryPicture,
      videoAt,
      linkStanding,
    },
    asking,
    otherAsk,
    composes,
    askDoors,
    withPictures,
  };
}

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
  useReplyDrawnCount(listed.item.thread);
  useReadOnOpen(listed);
  useScreenActivity((all) => threadActivity(listed, all));
  useNoteOpened({
    kind: SEARCH_FOUND_KIND.INBOX,
    id: listed.item.id,
    workspaceId: holderWorkspaceId(listed.holder),
  });
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;

    return () => {
      shown.current = false;
    };
  }, []);

  const navigation = useNavigation();
  const { [STAYS_PAGE.PARAM]: stays } = useLocalSearchParams<{ [STAYS_PAGE.PARAM]?: string }>();

  const threadRoute = (id: string) => ({
    pathname: onOwnTab(`/inbox/${encodeURIComponent(id)}`),
    params: listOpenParams(stays),
  });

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
  const thread = useThreadDrawn(listed, readerId, answer);
  const { item, holder, workspaceId, task, title, agentName, harness, agentFace, later } = thread;
  const { reacting, asking, composes, askDoors, withPictures } = thread;
  const inboxActs = useInboxActs();
  const keeping = useKeeping();
  const inStack = place.inStack;

  const doors = {
    onMark: (unread: boolean) => inboxActs.mark(inboxRowOf(item), unread),
    later: later.threadMenu(item),
    onCopyLink: () =>
      keeping.copyWords(
        linkOf(
          { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id },
          thread.workspaceStep,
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

  const page = (
    <ThreadPage
      path={path}
      status={task?.status}
      manager={"agent" in holder ? holder.agent.face : undefined}
      pathActions={pathActions}
      title={title}
      messages={thread.messages}
      replies={thread.replies}
      older={olderLine(thread.older, thread.carried)}
      opening={thread.opening}
      {...thread.drawing}
      standing={
        item.status === INBOX_STATUS.OPEN ? undefined : inboxSettledStanding(inboxRowOf(item))
      }
      asking={asking}
      {...(inStack
        ? {}
        : {
            pathInHead: true,
            acts: APP_SIDEBAR ? [] : acts,
            menu: APP_SIDEBAR ? undefined : menuWithout(menu, acts),
            foot: composes ? (
              <ThreadComposer
                item={item}
                answer={answer}
                agentName={agentName}
                place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
                doors={askDoors}
                askInThread={asking !== undefined}
                forOther={thread.otherAsk}
                inColumn
              />
            ) : undefined,
          })}
    />
  );

  if (!inStack) {
    return withPictures(
      <>
        {APP_SIDEBAR ? <StackColumnBar bar={{ acts, menu: menuWithout(menu, acts) }} /> : null}
        {page}
        {later.sheet}
        {reacting.sheet}
      </>,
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
          composes ? (
            <ThreadComposer
              item={item}
              answer={answer}
              agentName={agentName}
              place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
              doors={askDoors}
              askInThread={asking !== undefined}
              forOther={thread.otherAsk}
            />
          ) : null
        }
      >
        <Screen>{page}</Screen>
      </GlassDock>
      {later.sheet}
      {reacting.sheet}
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
  onOpen,
}: {
  readonly id: string;
  readonly onOpen: (id: string) => void;
}) {
  const { listed, readerId, feed, retry } = useInboxThread(id);

  if (listed === undefined) return <ThreadNotDrawn feed={feed} onRetry={retry} />;

  return <ThreadDetail listed={listed} readerId={readerId} place={{ inStack: false, onOpen }} />;
}

export type InboxHeld = {
  readonly agent?: string | undefined;
  readonly remind: ReturnType<typeof useRemind>;
  readonly later: Later;
};

const THREADS_NOT_READ = readFailedWords("your Manager threads");

function activityScopes(choice: ActivityChoice, needing: number): ListScopes {
  return {
    label: ACTIVITY_SCOPE_WORDS.LABEL,
    scopes: ACTIVITY_SCOPE_ORDER.map((each) => ({
      label: ACTIVITY_SCOPE_WORDS[each],
      count: each === ACTIVITY_SCOPE.NEEDS_YOU ? needing : undefined,
      selected: each === choice.scope,
      onPress: () => choice.choose(each),
    })),
  };
}

function useInboxFeedScreen(held: InboxHeld, choice?: ActivityChoice, view?: InboxView) {
  const shown = useInboxFeed(held.agent);
  const acts = useInboxActs();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const now = useMinute();
  const [sectionsOpen, setSectionsOpen] = useState(FEED_SECTIONS_OPEN_AT_FIRST);

  useAppReadyCount(
    shown.held > 0 || standingHolds(shown.inbox),
    PRODUCT_LANDING.INBOX,
    undefined,
    shown.inbox === HELD_STANDING.NEVER_FAILED,
  );

  const foldOf = (section: FeedSection) => ({
    folded: !sectionsOpen[section],
    onFold: (folded: boolean) => setSectionsOpen((held) => ({ ...held, [section]: !folded })),
  });

  const scope = choice?.scope ?? ACTIVITY_SCOPE.ALL;

  const catchUpCount = useMemo(
    () =>
      choice !== undefined && scope === ACTIVITY_SCOPE.NEEDS_YOU
        ? deckWaiting(shown.entries, now)
        : 0,
    [choice, scope, shown.entries, now],
  );

  const openCatchUp = useCallback(
    () => router.push(onOwnTab(IOS_CATCH_UP_ROUTE)),
    [router, onOwnTab],
  );

  return {
    shown,
    foldOf,
    refresh: acts.refresh,
    scope,
    scopes: choice === undefined ? undefined : activityScopes(choice, shown.needing),
    view: choice === undefined ? INBOX_VIEW.FEED : (view ?? INBOX_VIEW.FEED),
    catchUp:
      catchUpCount > 0 ? { label: catchUpOnWords(catchUpCount), onPress: openCatchUp } : undefined,
  };
}

export function inboxNotRead({ standing, retry, retryThreads }: InboxFeedRead): ReactNode {
  if (standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={FEED_WORDS.notRead}
        symbol={GLYPH.FAILED}
        readFailed
        action={{ label: TRY_AGAIN_WORDS, onPress: retry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (retryThreads === undefined) return undefined;

  return (
    <EmptyState
      title={THREADS_NOT_READ}
      symbol={GLYPH.FAILED}
      readFailed
      action={{ label: TRY_AGAIN_WORDS, onPress: retryThreads, look: BUTTON_LOOK.BORDERED }}
    />
  );
}

function FeedEmpty({ screen }: { readonly screen: ReturnType<typeof useInboxFeedScreen> }) {
  const { standing } = screen.shown;
  const words = FEED_WORDS;

  if (standing === HELD_STANDING.NEVER)
    return <EmptyState title={words.reading} symbol={words.glyph} loading />;

  const notRead = inboxNotRead(screen.shown);

  if (notRead !== undefined) return notRead;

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

  return (
    <EmptyState
      title={INBOX_FEED_EMPTY.CAUGHT_UP}
      description={INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
      symbol={words.glyph}
    />
  );
}

function feedSections(
  screen: ReturnType<typeof useInboxFeedScreen>,
): readonly FeedListSection<PhoneFeedEntry>[] {
  const { shown, foldOf } = screen;

  if (screen.scope === ACTIVITY_SCOPE.NEEDS_YOU)
    return [{ key: FEED_SECTION.NEEDS_YOU, entries: shown.needsYou }];

  const needsFold = foldOf(FEED_SECTION.NEEDS_YOU);
  const earlierFold = foldOf(FEED_SECTION.EARLIER);

  const needs = {
    key: FEED_SECTION.NEEDS_YOU,
    title: INBOX_FEED_WORDS.NEEDS_YOU,
    count: feedNeedsYouCount(shown.needsYou),
    entries: shown.needsYou,
    quiet: needsFold.folded ? undefined : INBOX_FEED_EMPTY.CAUGHT_UP_LINE,
    fold: needsFold,
  };

  const fresh = {
    key: FEED_SECTION.NEW,
    title: INBOX_FEED_WORDS.NEW,
    count: feedUnreadCount(shown.fresh),
    entries: shown.fresh,
    fold: foldOf(FEED_SECTION.NEW),
  };

  const earlier = {
    key: FEED_SECTION.EARLIER,
    title: INBOX_FEED_WORDS.EARLIER,
    count: earlierFold.folded ? shown.earlier.length : undefined,
    entries: shown.earlier,
    fold: earlierFold,
  };

  const handled = {
    key: FEED_SECTION.HANDLED,
    title: INBOX_FEED_WORDS.HANDLED,
    count: shown.handled.length,
    entries: shown.handled,
    fold: foldOf(FEED_SECTION.HANDLED),
  };

  return [
    needs,
    ...(shown.fresh.length === 0 ? [] : [fresh]),
    ...(shown.earlier.length === 0 ? [] : [earlier]),
    ...(shown.handled.length === 0 ? [] : [handled]),
  ];
}

function feedView(
  screen: ReturnType<typeof useInboxFeedScreen>,
  held: InboxHeld,
  onOpenItem: (id: string) => void,
) {
  const { shown, scopes } = screen;

  if (screen.scope === ACTIVITY_SCOPE.LATER && scopes !== undefined)
    return <LaterList later={held.later} scopes={scopes} />;

  const sections = feedSections(screen);
  const listing = sections.some((section) => section.entries.length > 0);

  const failure =
    shown.retryThreads === undefined
      ? undefined
      : { label: THREADS_NOT_READ, act: TRY_AGAIN_WORDS, onPress: shown.retryThreads };

  if (screen.view === INBOX_VIEW.PRIORITY) {
    return (
      <InboxPriorityList
        shown={shown}
        scopes={scopes}
        rest={
          screen.scope === ACTIVITY_SCOPE.ALL
            ? sections.filter((section) => section.key !== FEED_SECTION.NEEDS_YOU)
            : []
        }
        onOpenItem={onOpenItem}
        onRefresh={screen.refresh}
        later={held.later}
        removeDue={held.remind.removeDue}
        failure={failure}
        empty={<FeedEmpty screen={screen} />}
      />
    );
  }

  return (
    <InboxFeedList
      sections={sections}
      scopes={scopes}
      catchUp={screen.catchUp}
      readerId={shown.readerId}
      workspaceId={shown.workspaceId}
      onOpenItem={onOpenItem}
      onRefresh={screen.refresh}
      later={held.later}
      removeDue={held.remind.removeDue}
      failure={listing ? failure : undefined}
      empty={listing ? undefined : <FeedEmpty screen={screen} />}
      onAtEnd={screen.scope === ACTIVITY_SCOPE.ALL ? shown.onAtEnd : undefined}
    />
  );
}

function inboxFeedColumn(
  screen: ReturnType<typeof useInboxFeedScreen>,
  held: InboxHeld,
  select: (id: string) => void,
  menu: BarMenu | undefined,
) {
  return {
    chosen: false,
    view: feedView(screen, held, select),
    bar: { title: INBOX_TITLE, menu },
  };
}

function useFeedPush(
  screen: ReturnType<typeof useInboxFeedScreen>,
  stays?: typeof STAYS_PAGE.PAGE,
): (id: string) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return (id) => {
    handedOrders.set(
      id,
      feedSections(screen)
        .flatMap((section) => (section.fold?.folded === true ? [] : section.entries))
        .flatMap((entry) => (entry.kind === FEED_ENTRY.TASK_THREAD ? [entry.item.id] : [])),
    );

    const route = onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: id }));

    router.push({ pathname: route, params: listOpenParams(stays) });
  };
}

const INBOX_BAR = { title: INBOX_TITLE, headerTitle: "", headerLargeTitleEnabled: false } as const;

export const InboxFeedBar = memo(function InboxFeedBar({
  menu,
  subject = [],
}: {
  readonly menu: BarMenu | undefined;
  readonly subject?: readonly BarFootItem[] | undefined;
}) {
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const rail = useSideRail();
  const colors = useColors();

  return (
    <>
      <Stack.Screen options={INBOX_BAR} />
      <TitledBarLead title={INBOX_TITLE} switcher={switcher} />
      <Stack.Toolbar placement="right">
        {railSwitcher}
        {subject.map((item) =>
          isBarMenu(item) ? stackBarMenu(item, rail) : stackAct(item, colors.TEXT),
        )}
        {menu === undefined ? null : stackBarMenu(menu, rail)}
      </Stack.Toolbar>
    </>
  );
});

type ActivityLayoutProps = {
  readonly held: InboxHeld;
  readonly choice: ActivityChoice;
  readonly view: InboxView;
  readonly menu: BarMenu | undefined;
};

function InboxFeedStack({ held, choice, view, menu }: ActivityLayoutProps) {
  const screen = useInboxFeedScreen(held, choice, view);
  const open = useFeedPush(screen);

  return (
    <>
      <InboxFeedBar menu={menu} />
      <Screen>{feedView(screen, held, open)}</Screen>
    </>
  );
}

function InboxFeedPage({ held, choice, view, menu }: ActivityLayoutProps) {
  const screen = useInboxFeedScreen(held, choice, view);
  const open = useFeedPush(screen);
  const showSidebar = useShowSidebarAct();
  const lead = showSidebar === undefined ? [] : [showSidebar];

  return (
    <>
      <StackColumnBar bar={{ title: INBOX_TITLE, lead, menu }} />
      <Screen>{feedView(screen, held, open)}</Screen>
    </>
  );
}

function InboxFeedSplitScreen({
  selected,
  select,
  held,
  choice,
  view,
  menu,
}: ActivityLayoutProps & {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
}) {
  const screen = useInboxFeedScreen(held, choice, view);

  useSurfaceOpen(selected === undefined ? undefined : PRODUCT_SURFACE.THREAD, selected);

  const list = inboxFeedColumn(screen, held, select, menu);

  const detail =
    selected === undefined ? (
      <NoSelection title={noSelectionWords(TERM.INBOX_ITEM)} />
    ) : (
      <ThreadColumn key={selected} id={selected} onOpen={select} />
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

type InboxViewScreen = ComponentType<{
  readonly held: InboxHeld;
  readonly menu: BarMenu | undefined;
}>;

export type InboxViewScreens = Readonly<Partial<Record<InboxView, InboxViewScreen>>>;

export function InboxHeldScreen({ view: View }: { readonly view: InboxViewScreen }) {
  const shared = useContext(InboxHeldContext);

  return shared === undefined ? (
    <InboxOwnHeld view={View} />
  ) : (
    <View held={shared} menu={undefined} />
  );
}

function InboxOwnHeld({ view: View }: { readonly view: InboxViewScreen }) {
  const held = useInboxHeld();

  return (
    <>
      <View held={held} menu={undefined} />
      {held.later.sheet}
    </>
  );
}

export function InboxListScreen({ views }: { readonly views: InboxViewScreens }) {
  const shared = useContext(InboxHeldContext);

  return shared === undefined ? (
    <InboxOwnRoot views={views} />
  ) : (
    <InboxLayouts held={shared} views={views} />
  );
}

function InboxOwnRoot({ views }: { readonly views: InboxViewScreens }) {
  const held = useInboxHeld();

  return (
    <>
      <InboxLayouts held={held} views={views} />
      {held.later.sheet}
    </>
  );
}

function InboxLayouts({
  held,
  views,
}: {
  readonly held: InboxHeld;
  readonly views: InboxViewScreens;
}) {
  const viewChoice = useInboxViewChoice();
  const menu = inboxViewMenu(viewChoice);
  const Drawn = views[viewChoice.view];

  if (Drawn !== undefined) return <Drawn held={held} menu={menu} />;

  return <InboxFeedLayouts held={held} view={viewChoice.view} menu={menu} />;
}

function InboxFeedLayouts({
  held,
  view,
  menu,
}: {
  readonly held: InboxHeld;
  readonly view: InboxView;
  readonly menu: BarMenu | undefined;
}) {
  const sizeClass = useWindowSizeClass();
  const feedAlone = APP_SIDEBAR && sizeClass === WINDOW_SIZE_CLASS.REGULAR;
  const { selected, select } = useSplitSelection(SPLIT_TAB.INBOX, feedAlone);
  const choice = useActivityScope();

  if (feedAlone) return <InboxFeedPage held={held} choice={choice} view={view} menu={menu} />;

  if (sizeClass === WINDOW_SIZE_CLASS.REGULAR) {
    return (
      <InboxFeedSplitScreen
        selected={selected}
        select={select}
        held={held}
        choice={choice}
        view={view}
        menu={menu}
      />
    );
  }

  return <InboxFeedStack held={held} choice={choice} view={view} menu={menu} />;
}

function useInboxHeld(agent?: string): InboxHeld {
  const remind = useRemind();
  const later = useLater();

  return { agent, remind, later };
}

function AgentFeedStack({
  held,
  agentId,
  views,
}: {
  readonly held: InboxHeld;
  readonly agentId: string;
  readonly views?: ManagerViews | undefined;
}) {
  const screen = useInboxFeedScreen(held);
  const open = useFeedPush(screen, STAYS_PAGE.PAGE);

  useOpenDrawnCount(PRODUCT_SURFACE.INBOX, screen.shown.entries.length > 0);

  return (
    <>
      <AgentFeedBar agentId={agentId} views={views} />
      <Screen>{feedView(screen, held, open)}</Screen>
    </>
  );
}

const AgentFeedBar = memo(function AgentFeedBar({
  agentId,
  views,
}: {
  readonly agentId: string;
  readonly views: ManagerViews | undefined;
}) {
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const { name, face, harness } = useAgentLabel(agentId);

  const options = useMemo(
    () => ({ title: name, headerTitle: name, headerLargeTitleEnabled: false }),
    [name],
  );

  return (
    <>
      <Stack.Screen options={options} />
      <StackSubtitle
        words={AGENT_INBOX_TITLE}
        leading={regular}
        face={{ title: name, face, harness, working: false }}
      />
      {views === undefined ? null : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.View hidesSharedBackground>
            <ManagerViewsSwitch views={views} />
          </Stack.Toolbar.View>
        </Stack.Toolbar>
      )}
    </>
  );
});

export function AgentInboxList({
  id,
  views,
}: {
  readonly id: string;
  readonly views?: ManagerViews | undefined;
}) {
  const held = useInboxHeld(id);

  return (
    <>
      <AgentFeedStack held={held} agentId={id} views={views} />
      {held.later.sheet}
    </>
  );
}

export function AgentInboxScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();

  return <AgentInboxList id={id} />;
}

const InboxHeldContext = createContext<InboxHeld | undefined>(undefined);

export function InboxHeldProvider({ children }: { readonly children: ReactNode }) {
  const held = useInboxHeld();

  return (
    <InboxHeldContext value={held}>
      {children}
      {held.later.sheet}
    </InboxHeldContext>
  );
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
  const agentId = item?.agentId ?? "";
  const chatSelect = useMemo(() => selectManagerChat(agentId), [agentId]);

  const chatHeld = useQuery({ ...appStateQuery, select: chatSelect }).data?.rows?.messages;

  const listed =
    message === undefined
      ? undefined
      : (threadRootOf(page?.threads, agentId, message) ??
        (page?.threads.some((each) => each.agentId === agentId && each.rootId === message)
          ? message
          : undefined) ??
        heldThreadRootOf(chatHeld, message));

  const seeking = message !== undefined && listed === undefined;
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
  const params = useLocalSearchParams<{
    id: string;
    [STAYS_PAGE.PARAM]?: string;
    [OPENED_FROM.PARAM]?: string;
  }>();

  const { id } = params;
  const fromList = params[OPENED_FROM.PARAM] === OPENED_FROM.LIST;
  const { listed, readerId, feed, retry } = useInboxThread(id);
  const steps = useThreadSteps(id);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chat = useChatAskPlace(listed?.item);
  const feedAlone = APP_SIDEBAR;
  const chatAgent = chat?.agentId;
  const chatMessage = chat?.message;
  const chatRoot = chat?.root;
  const chatPlaced = chat?.placed === true;
  const focused = useIsFocused();
  const steppedAside = useRef(false);

  useEffect(() => {
    if (
      chatAgent === undefined ||
      chatMessage === undefined ||
      !chatPlaced ||
      !focused ||
      steppedAside.current
    )
      return;
    steppedAside.current = true;

    const root = chatRoot ?? chatMessage;

    router.replace({
      pathname: onOwnTab(MANAGER_THREAD_ROUTE),
      params: fromList
        ? { id: chatAgent, root, ask: chatMessage }
        : { id: chatAgent, root, message: chatMessage },
    });
  }, [chatAgent, chatMessage, chatRoot, chatPlaced, focused, fromList]);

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
