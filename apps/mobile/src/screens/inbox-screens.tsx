import { slackAvatarUrl } from "@repo/features/account-picture";
import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_LANDING, PRODUCT_PICTURE_KIND, PRODUCT_SURFACE } from "@repo/features/analytics";
import { inboxOpening } from "@repo/features/drafts-sent-model";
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
  holderRepository,
  holderTask,
  holderWorkspaceId,
  INBOX_EARLIER_WORDS,
  INBOX_FEED_EMPTY,
  INBOX_MEDIA,
  INBOX_NOT_READ,
  INBOX_READ_MARK,
  INBOX_SETTLED_STANDING,
  type InboxAnyHolder,
  type InboxDecideAsk,
  type InboxListed,
  inboxActivity,
  inboxLineKind,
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
import { undeliveredAnswers, withoutUndeliveredAnswers } from "@repo/features/inbox-undelivered";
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
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import {
  CHAT_ASK_FOCUS,
  type ChatAskPlace,
  chatAskPlaceOf,
  listedChatRoot,
  managerThreadHref,
} from "@repo/features/ios-chat-ask-route";
import { threadActivity } from "@repo/features/ios-system-activity";
import type { LaterThread } from "@repo/features/later-model";
import { LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  chatAskOf,
  inboxNoteSaid,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import { rootOfThreadRead } from "@repo/features/manager-chat-thread-read";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_VIEW, MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { storedTitle } from "@repo/features/plain-words";
import { setupItemAsked } from "@repo/features/setup-card-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { loadingWords, PATH_OPENS, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { INBOX_FEED, type InboxFeed, selectHeldChat } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue, standingHolds } from "@repo/host/held-read";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  ActivityRow,
  agentLead,
  BAR_TITLE,
  type BarMenu,
  BUTTON_LOOK,
  CHIP_MARK,
  ChipPullRequestsProvider,
  chatMessageActs,
  chatMessageMenu,
  EmptyState,
  FacesAtRest,
  type FeedListSection,
  GLYPH,
  GlassDock,
  HeldAsk,
  type MarkdownVideo,
  menuWithout,
  NewerAskCard,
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
  ThreadLinkRow,
  type ThreadMessage,
  ThreadPage,
  TRY_AGAIN_WORDS,
  taskLead,
  threadPreview,
  useChipMarkOf,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";

import { Equal, Struct } from "effect";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import {
  type ComponentProps,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ManagerNames } from "../agents/manager-names.js";
import { type ManagerViews, ManagerViewsSwitch } from "../agents/manager-views.js";
import { useClaimThreadBox } from "../agents/thread-box-claims.js";
import { useManagerChatThread, useShownAgent } from "../agents/use-agent.js";
import { useManagerNames } from "../agents/use-manager-names.js";
import { useMessagesMade, useWorkspaceStepOf } from "../agents/use-messages-made.js";
import { useInboxRawText } from "../agents/use-raw-text.js";
import { AppReadyCount } from "../app-ready.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useAppState, useWorkspaces } from "../host/use-app-state.js";
import { useInboxPinnedFirst, useInboxScope, useInboxWhose } from "../inbox/inbox-view-choices.js";
import {
  carriedSize,
  messageFiles,
  messagesMedia,
  useOpenOptionPage,
  useOpenThreadOnWeb,
} from "../inbox/message-files.js";
import { useRowLinkNames, useTitleLinkNames } from "../inbox/preview-link-names.js";
import {
  handThreadOrder,
  type ThreadSteps,
  type ThreadStepsProps,
  threadSteps,
  WithThreadSteps,
} from "../inbox/thread-steps.js";
import { useChatAskRoute, useOpeningRoute } from "../inbox/use-held-route.js";
import {
  type InboxThreadHeld,
  useInboxActs,
  useInboxListing,
  useInboxThread,
  useStandFrontSteps,
  useThreadMedia,
} from "../inbox/use-inbox.js";
import {
  type InboxFeedRead,
  type InboxFeedShown,
  type PhoneFeedEntry,
  useInboxFeed,
} from "../inbox/use-inbox-feed.js";
import { useItemReactions } from "../inbox/use-item-marks.js";
import { useInboxItemSeen } from "../inbox/use-item-seen.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import {
  pendingThreadFile,
  type ThreadAnswer,
  useThreadAnswer,
  useUndeliveredShown,
} from "../inbox/use-thread-answer.js";
import { type ThreadOlder, useThreadOlder } from "../inbox/use-thread-older.js";
import { useQueuedSend } from "../inbox/use-waiting-sends.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import { useKeeping } from "../keeping.js";
import { type Later, useLater } from "../later/use-later.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { useOpenLink } from "../open-link.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { useAppSidebar } from "../sidebar-shown.js";
import { STAYS_PAGE } from "../split-route.js";
import { StackMenuBar, stackBarMenu } from "../stack-bar-menu.js";
import { StackColumnBar } from "../stack-column-bar.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab } from "../tab-route.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
import { PicturesProvider } from "../use-pictures.js";
import {
  type AskSeen,
  answeredParts,
  askCardMedia,
  HeldAskCard,
  ThreadComposer,
  threadActs,
  threadAsking,
  threadMenu,
  undeliveredOf,
} from "./inbox-ask.js";
import { InboxFeedList } from "./inbox-feed.js";
import { useRemind } from "./inbox-remind.js";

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
  readonly compact?: boolean | undefined;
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
  const managerNames = useManagerNames();
  const task = holderTask(holder);

  return (
    <InboxRow
      item={item}
      holder={holder}
      taskId={task?.id}
      workspaceId={holderWorkspaceId(holder)}
      taskName={managerNames.holderNameOf(holder)}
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
  compact = false,
}: InboxRowActs & InboxRowThread) {
  const unread = isUnread(item);
  const waitsOn = inboxWaitsOn(item);
  const { name: agentName, harness } = useAgentLabel(item.agentId);
  const links = useRowLinkNames(item);
  const title = storedTitle(item.title, links);
  const workspaces = useWorkspaces();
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
    via: by.agent || slackAuthor !== undefined ? undefined : by.via,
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

  if (compact) {
    return (
      <ThreadLinkRow
        id={shown.id}
        title={title}
        holder={taskName}
        line={inboxLineKind(item)}
        needsYou={activity.needsYou}
        unread={unread}
        done={shown.done}
        at={item.updatedAt}
        due={item.remindAt}
        trailingActions={shown.trailingActions}
        leadingActions={shown.leadingActions}
        menu={shown.menu}
        preview={shown.preview}
        link={link}
      />
    );
  }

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
    onPress: () => answer.sendPick({ ...EMPTY_INBOX_DRAFT, choices: [option.label] }),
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

function agentLabelOf(
  agent: ListedAgent | undefined,
  managerNames: ManagerNames,
): {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
} {
  return agent === undefined
    ? { name: UNLISTED_AGENT, harness: undefined, face: undefined }
    : { name: managerNames.nameOf(agent), harness: providerOf(agent.model), face: agent.face };
}

export function useAgentLabel(agentId: string): ReturnType<typeof agentLabelOf> {
  return agentLabelOf(useAgentRow(agentId), useManagerNames());
}

type ThreadPlace =
  | { readonly inStack: true; readonly steps: ThreadSteps }
  | {
      readonly inStack: false;
      readonly onOpen: (id: string) => void;
    };

const THREAD_ROUTE = "inbox/[id]";

const THREAD_MENU_STANDING: BarMenu = { ...MORE, choices: [], actions: [] };

const THREAD_MENU_DIMMED: BarMenu = { ...THREAD_MENU_STANDING, disabled: true };

function threadBar(menu: BarMenu) {
  return <Stack.Toolbar placement="right">{stackBarMenu(menu)}</Stack.Toolbar>;
}

export function threadRouteBar() {
  return (
    <Stack.Screen name={THREAD_ROUTE} options={{ title: "" }}>
      {threadBar(THREAD_MENU_STANDING)}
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

export interface ThreadDrawnExtra {
  readonly reply?: (() => void) | undefined;
  readonly markUnread?: ((messageId: string, sentAt: number) => void) | undefined;
  readonly onLater?: ((subject: LaterSubject) => void) | undefined;
}

export function useThreadDrawn(
  listed: InboxThreadHeld,
  readerId: string | undefined,
  answer: ThreadAnswer,
  seen?: AskSeen,
  extra?: ThreadDrawnExtra,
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
  const managerNames = useManagerNames();

  const {
    name: agentName,
    harness,
    face: agentFace,
  } = agentLabelOf(useShownAgent(item.agentId), managerNames);

  const pictureOf = useMemberPictures();
  const agentMark = useChipMarkOf()({ kind: ENTITY_KIND.AGENT, agentId: item.agentId });

  const writerManager =
    agentMark?.kind === CHIP_MARK.MANAGER ? { face: agentMark.face, working: false } : undefined;

  const undelivered = useUndeliveredShown(item);
  const queuedSend = useQueuedSend();

  const messages = useMemo(
    () => inboxThreadMessages(undelivered.item, agentName, readerId),
    [undelivered.item, agentName, readerId],
  );

  const heldAnswers = useMemo(
    () => undeliveredAnswers(item.thread, undelivered.lines),
    [item.thread, undelivered.lines],
  );

  const settledAsks = useMemo(() => {
    const thread = undelivered.item.thread ?? [];

    return {
      answered: withoutUndeliveredAnswers(inboxAnsweredAsks(thread), heldAnswers.compact),
      inWords: withoutUndeliveredAnswers(inboxAnsweredInWords(thread), heldAnswers.compact),
      resolvedNotes: inboxResolvedNoteAsks(undelivered.item, thread),
      marked: inboxAnsweredMarks(thread),
      setAside: inboxSetAsideAsks(thread),
    };
  }, [undelivered.item, heldAnswers]);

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

  const workspaces = useWorkspaces();
  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);
  const workspaceStepOf = useWorkspaceStepOf();
  const chatMade = useMessagesMade("agent" in holder ? holder.agent.id : undefined);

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
  const rawText = useInboxRawText(item);

  const root = carried[0];
  const whole = listed.reading !== true && carried.length <= INBOX_BOUNDS.MAX_MESSAGES_READ;

  const replies =
    whole && root !== undefined ? { root: root.id, count: carried.length - 1 } : undefined;

  const undeliveredLines = new Map(undelivered.lines.map((line) => [line.key, line]));
  const compactLines = new Set(heldAnswers.compact.map((line) => line.key));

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
          ? {
              ...event.who,
              harness,
              manager: writerManager,
              onOpen: writerOpen(item.agentId, event.who),
            }
          : {
              ...event.who,
              picture: pictureOf(event.who.id),
              onOpen: writerOpen(item.agentId, { agent: false, userId: event.who.id }),
            },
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

  const openAskMessageId =
    item.status === INBOX_STATUS.OPEN ? openAskOf(itemThread)?.message.id : undefined;

  const marksOf = (
    id: string,
    at: number,
  ): Pick<ThreadMessage, "link" | "more" | "menu" | "reminded" | "reactions"> => {
    if (!persisted.has(id)) return {};
    const subject = { kind: LATER_SUBJECT.MESSAGE, itemId: item.id, messageId: id };
    const offered = reacting.offersOf(id);
    const markUnread = extra?.markUnread;

    const menu = chatMessageMenu({
      reply: extra?.reply,
      acts: chatMessageActs({
        markUnread: markUnread === undefined ? undefined : () => markUnread(id, at),
        resolve: id === openAskMessageId ? answer.resolve : undefined,
        raw: rawText.rawOf?.(id),
      }),
      reactions: offered.groups,
      later: [later.messageGroup(subject, extra?.onLater)],
    });

    return {
      link: linkOf(
        { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id, messageId: id },
        workspaceStep,
      ),
      more: menu.more,
      menu: menu.groups,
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
      typed: true,
      quoteHolder: { agentId: item.agentId, messageId: message.id },
      settles: noteSaid.get(message.id),
      after: eventsOf(index),
      ...answeredParts(
        compactLines.has(message.id) ? { ...message, values: undefined } : message,
        shownAnswer,
        { title: askTitle, links: askLinks, doors: askDoors },
      ),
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
      waiting: queuedSend(message.id),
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
      ...marksOf(message.id, message.at),
      made: chatMade.own.get(message.id) ?? (index === 0 ? chatMade.own.get(item.id) : undefined),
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

  const chipPullRequests = useChipPullRequests(task?.id);

  const otherAsk = chatAsk?.kind === CHAT_ASK.OTHER;
  const threadAsk = threadAsking(item, answer, askDoors, seen, otherAsk);
  const composes = setup === undefined;

  const asking =
    !heldAnswers.holdsAsk && messages.some((message) => message.id === threadAsk?.messageId)
      ? threadAsk
      : undefined;

  const askInThread = asking !== undefined || heldAnswers.holdsAsk;

  const withPictures = (node: ReactNode) => (
    <LinkWorkspace id={workspaceId}>
      <PicturesProvider
        owner={PICTURE_OWNER.INBOX}
        ownerId={item.id}
        kind={PRODUCT_PICTURE_KIND.INBOX}
      >
        <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>{node}</ChipPullRequestsProvider>
      </PicturesProvider>
    </LinkWorkspace>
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
    agentWriter: { name: agentName, harness, manager: writerManager },
    carried,
    older,
    workspaceStep,
    openOnWeb,
    later,
    laterMenu: later.threadMenu(item, extra?.onLater),
    reacting,
    rawText,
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
      workspaceStepOf,
    },
    asking,
    askInThread,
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
  focusMessage,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly place: ThreadPlace;
  readonly focusMessage?: string | undefined;
}) {
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const appSidebar = useAppSidebar();
  useReplyDrawnCount(listed.item.thread);
  useInboxItemSeen(listed);
  useScreenActivity((all) => threadActivity(listed, all));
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

  const chatAskRoute = useChatAskRoute();

  const inboxRoute = (id: string) => ({
    pathname: onOwnTab(`/inbox/${encodeURIComponent(id)}`),
    params: listOpenParams(stays),
  });

  const openStarted = (id: string) => {
    if (!shown.current || !navigation.isFocused()) return;

    if (!place.inStack) {
      place.onOpen(id);

      return;
    }

    const chat = chatAskRoute(id, CHAT_ASK_FOCUS.ASK);
    router.replace(chat === undefined ? inboxRoute(id) : onOwnTab(chat));
  };

  const stepTo = (id: string | undefined) => {
    if (id === undefined || !place.inStack) return;
    const chat = chatAskRoute(id, CHAT_ASK_FOCUS.ASK);

    if (chat !== undefined) {
      router.replace(onOwnTab(chat));

      return;
    }

    handThreadOrder(id, place.steps.order);
    router.replace(inboxRoute(id));
  };

  useStandFrontSteps(place.inStack ? place.steps : {}, stepTo, place.inStack);

  const answer = useThreadAnswer(listed, readerId, openStarted);
  const thread = useThreadDrawn(listed, readerId, answer);

  useEffect(() => {
    if (
      focusMessage === undefined ||
      thread.older.load === undefined ||
      thread.older.loading ||
      thread.older.failed
    ) {
      return;
    }

    if (thread.messages.some((message) => message.id === focusMessage)) return;
    thread.older.load();
  }, [focusMessage, thread.messages, thread.older]);
  const { item, holder, workspaceId, task, title, agentName, harness, agentFace, later } = thread;
  const { reacting, rawText, asking, askInThread, composes, askDoors, withPictures } = thread;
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
  const acts = threadActs(item, answer);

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

  const managerNames = useManagerNames();
  const path = task === undefined ? [managerNames.holderNameOf(holder)] : [task.name, agentName];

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
      focusMessage={focusMessage}
      {...(inStack
        ? {}
        : {
            pathInHead: true,
            acts: appSidebar ? [] : acts,
            menu: appSidebar ? undefined : menuWithout(menu, acts),
            foot: composes ? (
              <ThreadComposer
                item={item}
                answer={answer}
                place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
                doors={askDoors}
                askInThread={askInThread}
                forOther={thread.otherAsk}
                inColumn
              />
            ) : undefined,
          })}
    />
  );

  const pathInBar = appSidebar && regular;
  const barTitle = pathInBar ? path.join(PATH_PART) : title;

  const barOptions = useMemo(
    () => ({
      title: barTitle,
      headerTitleStyle: pathInBar
        ? { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED }
        : { ...BAR_TITLE.SCREEN, color: colors.TEXT },
    }),
    [barTitle, pathInBar, colors],
  );

  if (!inStack) {
    return withPictures(
      <>
        {appSidebar ? <StackColumnBar bar={{ acts, menu: menuWithout(menu, acts) }} /> : null}
        {page}
        {later.sheet}
        {reacting.sheet}
        {rawText.sheet}
      </>,
    );
  }

  return withPictures(
    <>
      <Stack.Screen options={barOptions} />
      {pathInBar ? null : (
        <StackSubtitle
          words={task === undefined ? managerNames.holderNameOf(holder) : task.name}
          leading={regular}
        />
      )}
      <StackMenuBar menu={compactMenu} />
      <GlassDock
        bar={
          composes ? (
            <ThreadComposer
              item={item}
              answer={answer}
              place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
              doors={askDoors}
              askInThread={askInThread}
              forOther={thread.otherAsk}
            />
          ) : null
        }
      >
        <Screen>{page}</Screen>
      </GlassDock>
      {later.sheet}
      {reacting.sheet}
      {rawText.sheet}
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

type InboxHeld = {
  readonly agent?: string | undefined;
  readonly remind: ReturnType<typeof useRemind>;
  readonly later: Later;
};

const THREADS_NOT_READ = readFailedWords("your Manager threads");

function useInboxFeedScreen(held: InboxHeld) {
  const shown = useInboxFeed(held.agent);
  const acts = useInboxActs();
  const [sectionsOpen, setSectionsOpen] = useState(FEED_SECTIONS_OPEN_AT_FIRST);

  const sections = useMemo(
    () =>
      feedSections(shown, (section: FeedSection) => ({
        folded: !sectionsOpen[section],
        onFold: (folded: boolean) => setSectionsOpen((held) => ({ ...held, [section]: !folded })),
      })),
    [shown, sectionsOpen],
  );

  return {
    shown,
    sections,
    refresh: acts.refresh,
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
  shown: InboxFeedShown,
  foldOf: (section: FeedSection) => NonNullable<FeedListSection<PhoneFeedEntry>["fold"]>,
): readonly FeedListSection<PhoneFeedEntry>[] {
  const needsFold = foldOf(FEED_SECTION.NEEDS_YOU);
  const earlierFold = foldOf(FEED_SECTION.EARLIER);

  const needs = {
    key: FEED_SECTION.NEEDS_YOU,
    title: INBOX_FEED_WORDS.NEEDS_YOUR_CALL,
    count: feedNeedsYouCount(shown.needsYou),
    entries: shown.needsYou,
    quiet: needsFold.folded ? undefined : INBOX_FEED_EMPTY.CAUGHT_UP_LINE,
    fold: needsFold,
  };

  const fresh = {
    key: FEED_SECTION.NEW,
    title: INBOX_FEED_WORDS.NEEDS_YOUR_LOOK,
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
  const { shown } = screen;

  const ready = (
    <AppReadyCount
      shown={shown.held > 0 || standingHolds(shown.inbox)}
      landing={PRODUCT_LANDING.INBOX}
      rowsKept={undefined}
      failed={shown.inbox === HELD_STANDING.NEVER_FAILED}
    />
  );

  const { sections } = screen;
  const listing = sections.some((section) => section.entries.length > 0);

  const failure =
    shown.retryThreads === undefined
      ? undefined
      : { label: THREADS_NOT_READ, act: TRY_AGAIN_WORDS, onPress: shown.retryThreads };

  return (
    <>
      {ready}
      <InboxFeedList
        sections={sections}
        readerId={shown.readerId}
        workspaceId={shown.workspaceId}
        onOpenItem={onOpenItem}
        onRefresh={screen.refresh}
        later={held.later}
        removeDue={held.remind.removeDue}
        failure={listing ? failure : undefined}
        empty={listing ? undefined : <FeedEmpty screen={screen} />}
        onAtEnd={shown.onAtEnd}
      />
    </>
  );
}

function useFeedPush(
  screen: ReturnType<typeof useInboxFeedScreen>,
  stays?: typeof STAYS_PAGE.PAGE,
): (id: string) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chatAskRoute = useChatAskRoute();
  const latest = useRef({ screen, stays, router, onOwnTab, chatAskRoute });

  useEffect(() => {
    latest.current = { screen, stays, router, onOwnTab, chatAskRoute };
  });

  return useCallback((id: string) => {
    const current = latest.current;
    const { sections } = current.screen;

    const item = sections
      .flatMap((section) => section.entries)
      .find((entry) => entry.kind === FEED_ENTRY.TASK_THREAD && entry.item.id === id);

    const chat = current.chatAskRoute(
      id,
      CHAT_ASK_FOCUS.ASK,
      item?.kind === FEED_ENTRY.TASK_THREAD ? item.item : undefined,
    );

    if (chat !== undefined) {
      current.router.push(current.onOwnTab(chat));

      return;
    }

    handThreadOrder(
      id,
      sections
        .flatMap((section) => (section.fold?.folded === true ? [] : section.entries))
        .flatMap((entry) => (entry.kind === FEED_ENTRY.TASK_THREAD ? [entry.item.id] : [])),
    );

    const route = current.onOwnTab(
      iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: id }),
    );

    current.router.push({ pathname: route, params: listOpenParams(current.stays) });
  }, []);
}

function ThreadStepsFromListing({ id, draw }: ThreadStepsProps) {
  const { show } = useInboxScope();
  const { whose } = useInboxWhose();
  const { pinnedFirst } = useInboxPinnedFirst();
  const listing = useInboxListing({ show, search: "", pinnedFirst, whose });
  const order = listing.listed.map(({ item }) => item.id);

  return draw(threadSteps(id, order));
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
      <AgentFeedBar agentId={agentId} words={AGENT_INBOX_TITLE} views={views} />
      <Screen>{feedView(screen, held, open)}</Screen>
    </>
  );
}

export const AgentFeedBar = memo(function AgentFeedBar({
  agentId,
  words,
  views,
}: {
  readonly agentId: string;
  readonly words: string;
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
        words={words}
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
    <FacesAtRest>
      <AgentFeedStack held={held} agentId={id} views={views} />
      {held.later.sheet}
    </FacesAtRest>
  );
}

export function AgentInboxScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();

  return <AgentInboxList id={id} />;
}

export function useChatAskPlace(item: InboxFields | undefined): ChatAskPlace | undefined {
  const agent = useAgentRow(item?.agentId ?? "");
  const message = item === undefined ? undefined : managerAskMessage(item, agent?.kind);
  const { page } = useManagerThreads(message !== undefined);
  const agentId = item?.agentId ?? "";
  const chatSelect = useMemo(() => selectHeldChat(agentId), [agentId]);

  const chatHeld = useAppState(chatSelect)?.rows?.messages;

  const listed =
    message === undefined ? undefined : listedChatRoot(page?.threads, chatHeld, agentId, message);

  const seeking = message !== undefined && listed === undefined;
  const sought = useManagerChatThread(agentId, seeking ? message : undefined);

  if (item === undefined || message === undefined) return undefined;

  return chatAskPlaceOf(item.agentId, message, listed, {
    root: rootOfThreadRead(heldValue(sought)),
    settled:
      sought.standing === HELD_STANDING.LIVE || sought.standing === HELD_STANDING.NEVER_FAILED,
  });
}

export function InboxThreadScreen() {
  const params = useLocalSearchParams<{
    id: string;
    message?: string;
    [STAYS_PAGE.PARAM]?: string;
    [OPENED_FROM.PARAM]?: string;
  }>();

  const { id } = params;
  const fromList = params[OPENED_FROM.PARAM] === OPENED_FROM.LIST;
  const { listed, readerId, feed, retry, home } = useInboxThread(id);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chat = useChatAskPlace(listed?.item);
  const chatAgent = chat?.agentId;
  const chatMessage = chat?.message;
  const chatRoot = chat?.root;
  const chatPlaced = chat?.placed === true;
  const steppedAside = useRef(false);
  const homeAgent = useAgentRow(home?.agentId);
  const openingRoute = useOpeningRoute();

  const homeRoute =
    listed === undefined && home !== undefined
      ? openingRoute(inboxOpening(undefined, homeAgent, home))
      : undefined;

  useFocusEffect(
    useCallback(() => {
      if (homeRoute === undefined || steppedAside.current) return;
      steppedAside.current = true;
      router.replace(onOwnTab(homeRoute));
    }, [homeRoute, onOwnTab, router]),
  );

  useFocusEffect(
    useCallback(() => {
      if (
        chatAgent === undefined ||
        chatMessage === undefined ||
        !chatPlaced ||
        steppedAside.current
      )
        return;
      steppedAside.current = true;

      const { pathname, params } = managerThreadHref(
        { agentId: chatAgent, message: chatMessage, root: chatRoot, placed: true },
        fromList ? CHAT_ASK_FOCUS.ASK : CHAT_ASK_FOCUS.MESSAGE,
      );

      router.replace({ pathname: onOwnTab(pathname), params });
    }, [chatAgent, chatMessage, chatRoot, chatPlaced, fromList, onOwnTab, router]),
  );

  useSurfaceOpen(PRODUCT_SURFACE.THREAD, id);
  useOpenDrawnCount(PRODUCT_SURFACE.THREAD, listed !== undefined);

  const draw = (steps: ThreadSteps) => (
    <FacesAtRest>
      {listed !== undefined && (chat === undefined || chat.placed) ? (
        <ThreadDetail
          listed={listed}
          readerId={readerId}
          place={{ inStack: true, steps }}
          focusMessage={params.message}
        />
      ) : (
        <>
          <Stack.Screen options={{ title: "" }} />
          {threadBar(THREAD_MENU_DIMMED)}
          <Screen>
            {chat === undefined || chat.placed ? (
              <ThreadNotDrawn feed={feed} onRetry={retry} />
            ) : (
              <EmptyState title={READING_THREAD} symbol={GLYPH.THREAD} loading />
            )}
          </Screen>
        </>
      )}
    </FacesAtRest>
  );

  return <WithThreadSteps id={id} draw={draw} fallback={ThreadStepsFromListing} />;
}
