import type { ManagerChatSending } from "@repo/features/agent-view";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { type HeldReminders, heldReminders } from "@repo/features/held-reminder-model";
import type { ImageDimensions } from "@repo/features/image-signature";
import { ANSWER_IN_THREAD, askSummaryWords } from "@repo/features/inbox-ask-words";
import { inboxAttachmentOf, inboxPictureDestination } from "@repo/features/inbox-attachment-link";
import { type InboxRow, inboxDigestThread, inboxRowThread } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import {
  FEED_ENTRY,
  FEED_NEED,
  FEED_NEED_WORDS,
  FEED_SETTLE,
  type FeedManagerThread,
  type FeedNeed,
  type FeedTaskThread,
  feedEntryMark,
  feedEntryRead,
  feedEntryTitle,
  feedReminderMark,
  INBOX_FEED_WORDS,
  inboxLineMessage,
  threadReminderDue,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  holderTask,
  holderWorkspaceId,
  INBOX_MEDIA,
  INBOX_READ_MARK,
  type InboxAnyHolder,
  type InboxKnownAsk,
  type InboxThreadMessage,
  inboxThreadMessages,
  isUnread,
  knownAsk,
  readersItem,
  SETTLED_SAID,
} from "@repo/features/inbox-list-model";
import { threadResolvedAsk } from "@repo/features/inbox-settled-asks";
import { INBOX_ASK, inboxThreadWithOlder, openAskOf } from "@repo/features/inbox-wire";
import { iosAgentRoute } from "@repo/features/ios-app-links";
import {
  CHAT_THREAD_LINE,
  type ChatAnswerShown,
  type ChatAskResolve,
  chatAnswerShown,
  chatAskMessage,
  chatLineAnswer,
  chatLineSettled,
  chatResolveShown,
  chatThreadAsk,
  feedThreadLines,
  inboxNoteSaid,
  mergedChatThreadAsks,
} from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  sendingChatAttachments,
} from "@repo/features/manager-chat-live";
import {
  cardThreadOf,
  threadMessagesOf,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import { chatRunOpens, inboxRunMark } from "@repo/features/manager-chat-view";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  type ManagerThreadMessage,
  type ManagerThreadView,
  threadClientKeys,
} from "@repo/features/manager-threads-live";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  cardNewFrom,
  cardNewLineOf,
  type NewLineHolds,
  type NewLineMessage,
  type NewLineThread,
  newLineAt,
  newLineHolds,
  splittingReadThrough,
  threadWroteThrough,
  wroteThroughOf,
} from "@repo/features/new-line-model";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { storedTitle } from "@repo/features/plain-words";
import { READ_MARK } from "@repo/features/read-mark";
import { type ShownHolds, shownHolds } from "@repo/features/shown-replies-model";
import { ACT_KIND } from "@repo/host/acts";
import {
  selectInboxHoldings,
  selectManagerChat,
  selectManagerChatThread,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  ASK_GLYPH,
  type ChatCardPicture,
  chatAnswerParts,
  chatCardPictures,
  FEED_FOOT,
  FeedAskFoot,
  FeedCard,
  type FeedCardEarlier,
  type FeedCardMessage,
  type FeedCardStanding,
  type FeedCatchUp,
  FeedList,
  type FeedListSection,
  FeedNotice,
  type FeedPlaceMark,
  type FeedReadFailure,
  FeedReplyPress,
  type FeedSwipes,
  feedCardSlice,
  feedFootOf,
  GLYPH,
  type LaterKnownSubject,
  type ListScopes,
  type MarkdownVideo,
  type MarkdownWordPicture,
  type MessageReminded,
  type OptionMediaDoors,
  type PictureRef,
  ROW_ACTION_TONE,
  type RowAction,
  THREAD_MEDIA,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { memo, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { THREAD_BOX, useThreadBoxCarry } from "../agents/thread-box-carry.js";
import { useThreadBoxClaimed } from "../agents/thread-box-claims.js";
import {
  useManagerChatThread,
  useManagerChatThreadRetry,
  useShownAgent,
} from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useChosenInboxItemThread } from "../inbox/inbox-groups.js";
import { useThreadMessages, useThreadsMessages } from "../inbox/inbox-rows.js";
import {
  carriedSize,
  messageFiles,
  messagesMedia,
  useOpenOptionPage,
  useOpenThreadOnWeb,
} from "../inbox/message-files.js";
import { useRowLinkNames, useTitleLinkNames } from "../inbox/preview-link-names.js";
import { SetupAskCard } from "../inbox/setup-cards.js";
import { useFeedViewReads } from "../inbox/use-feed-view-reads.js";
import {
  type ThreadFiles,
  useInboxActs,
  useInboxThread,
  useThreadMedia,
  useThreadsMedia,
} from "../inbox/use-inbox.js";
import type { PhoneFeedEntry } from "../inbox/use-inbox-feed.js";
import type { PriorityMark } from "../inbox/use-inbox-priority.js";
import { pendingThreadFile, useThreadAnswer } from "../inbox/use-thread-answer.js";
import { useThreadOlder } from "../inbox/use-thread-older.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import type { Later } from "../later/use-later.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { lowerKeyboard } from "../native-interactions-module.js";
import { NotificationAskCard, useNotificationAsked } from "../notification-ask.js";
import { useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow, useTaskRow } from "../tasks/task-windows.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import {
  answeredParts,
  askCardMedia,
  REPLY_WORDS,
  type RowMessageLinks,
  rowItem,
  rowMessageParts,
} from "./inbox-ask.js";
import { InboxItemBox } from "./inbox-item-box.js";
import type { useRemind } from "./inbox-remind.js";
import { ChatThreadBox } from "./manager-thread-screens.js";

const MANAGER_THREAD_ROUTE = "/agents/[id]/thread/[root]";

const UNNAMED_MANAGER = "Manager";

const UNLISTED_AGENT = "Agent";

const MARK_REFUSED = "The thread wasn't marked.";

const DONE_REFUSED = "The thread wasn't marked done.";

const INBOX_FEED_ID = "inbox-feed";

const PLAYED_LABEL = {
  [INBOX_MEDIA.VIDEO]: "Video",
  [INBOX_MEDIA.AUDIO]: "Sound clip",
} as const;

type FeedAsking = FeedManagerThread<InboxAnyHolder, InboxRow>["asks"][number];

function FeedSetupFoot({
  asking,
  readerId,
}: {
  readonly asking: FeedAsking;
  readonly readerId: string | undefined;
}) {
  const { item, holder } = asking;

  const listed = useMemo(() => {
    const { digest, ...fields } = item;

    return {
      holder,
      item: { ...fields, thread: inboxDigestThread(digest) },
      glance: true as const,
    };
  }, [item, holder]);

  return <SetupAskCard item={listed.item} answer={useThreadAnswer(listed, readerId)} />;
}

function FeedAskSummary({
  ask,
  onOpenThread,
}: {
  readonly ask: InboxKnownAsk;
  readonly onOpenThread: () => void;
}) {
  return (
    <FeedAskFoot
      words={askSummaryWords(ask)}
      glyph={ASK_GLYPH[ask.type]}
      act={ANSWER_IN_THREAD}
      options={[]}
      note={undefined}
      onOpen={onOpenThread}
    />
  );
}

function FeedFootSlot({
  seen,
  asking,
  readerId,
  elsewhere = false,
  onOpenThread,
  box,
}: {
  readonly seen: boolean;
  readonly asking: FeedAsking | undefined;
  readonly readerId: string | undefined;
  readonly elsewhere?: boolean | undefined;
  readonly onOpenThread: () => void;
  readonly box: (press: ReactNode, asked: FeedAsking | undefined) => ReactNode;
}) {
  const ask = asking === undefined ? undefined : rowAsk(asking.item, readerId);
  const asked = ask === undefined ? undefined : asking;

  if (asked !== undefined && ask?.type === INBOX_ASK.SETUP)
    return <FeedSetupFoot key={asked.item.id} asking={asked} readerId={readerId} />;

  const press =
    ask === undefined ? (
      <FeedReplyPress words={REPLY_WORDS} onPress={onOpenThread} />
    ) : (
      <FeedAskSummary ask={ask} onOpenThread={onOpenThread} />
    );

  return feedFootOf({ seen, elsewhere }) === FEED_FOOT.BOX ? box(press, asked) : press;
}

function ItemCardBox({
  itemId,
  agentName,
  asked,
  press,
}: {
  readonly itemId: string;
  readonly agentName: string;
  readonly asked: boolean;
  readonly press: ReactNode;
}) {
  const { listed, readerId } = useInboxThread(itemId);

  if (listed === undefined) return press;

  return (
    <InboxItemBox
      listed={listed}
      readerId={readerId}
      agentName={agentName}
      askInThread={!asked}
      inCard
    />
  );
}

function ManagerAskBox({
  agentId,
  root,
  itemId,
  agentName,
  press,
}: {
  readonly agentId: string;
  readonly root: string;
  readonly itemId: string;
  readonly agentName: string;
  readonly press: ReactNode;
}) {
  useThreadBoxCarry(agentId, root, { box: THREAD_BOX.INBOX, itemId }, undefined);

  return <ItemCardBox itemId={itemId} agentName={agentName} asked press={press} />;
}

function rowAsk(item: InboxRow, readerId: string | undefined): InboxKnownAsk | undefined {
  const asking = openAskOf(item.digest.openAsks);

  if (asking === undefined || !knownAsk(asking.ask) || !readersItem(item, readerId))
    return undefined;

  return asking.ask;
}

function dueItemIds(entry: PhoneFeedEntry): readonly string[] {
  return feedEntryRead(entry).dueItems.map(({ item }) => item.id);
}

function clearDue(
  itemIds: readonly string[],
  remindMany: (itemIds: readonly string[], until: number | null) => void,
): void {
  if (itemIds.length > 0) remindMany(itemIds, null);
}

function entryKey(entry: PhoneFeedEntry): string {
  return entry.key;
}

interface FeedDoors {
  readonly readerId: string | undefined;
  readonly marks: ReadonlyMap<string, PriorityMark> | undefined;
  readonly pictureOf: PictureOf;
  readonly onOpenItem: (id: string) => void;
  readonly onOpenLink: (address: string) => void;
  readonly inView: (key: string) => (inView: boolean) => void;
  readonly opened: (key: string) => void;
  readonly remind: Pick<ReturnType<typeof useRemind>, "removeDue">;
  readonly reminders: HeldReminders;
  readonly settle: FeedSettleAction;
  readonly newLines: NewLineHolds;
  readonly shownReplies: ShownHolds;
  readonly earlierOpened: Set<string>;
}

type FeedSettleAction = (entry: PhoneFeedEntry) => RowAction | undefined;

function feedStanding(entry: PhoneFeedEntry, doors: FeedDoors): FeedCardStanding | undefined {
  const mark = feedEntryMark(entry, doors.readerId, Date.now());

  if (mark === undefined) return undefined;
  const { status, label, settled } = mark;

  return { status, label, settled, onPress: doors.settle(entry)?.onPress };
}

function needWords(
  entry: { readonly need?: FeedNeed | undefined },
  reminder: MessageReminded | undefined,
): string | undefined {
  if (entry.need === undefined) return undefined;

  return entry.need === FEED_NEED.REMINDER && reminder !== undefined
    ? undefined
    : FEED_NEED_WORDS[entry.need];
}

function lettingGo<Action extends { readonly onPress: () => void }>(
  reminders: HeldReminders,
  key: string,
  action: Action | undefined,
): Action | undefined {
  return action === undefined
    ? undefined
    : {
        ...action,
        onPress: () => {
          reminders.letGo(key);
          action.onPress();
        },
      };
}

interface FeedAgentWriter {
  readonly name: string;
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFace | null | undefined;
}

function threadLineMessage(
  message: ManagerThreadMessage,
  readerId: string | undefined,
): NewLineMessage {
  return { id: message.id, at: message.createdAt, own: message.authorUserId === readerId };
}

type FeedCardAnswer = Pick<FeedCardMessage, "stamp" | "answered" | "values">;

function itemCardMessage(
  shown: InboxThreadMessage,
  agentId: string,
  agent: FeedAgentWriter,
  pictureOf: PictureOf,
  writerOpen: ReturnType<typeof useWriterOpen>,
  continues: boolean,
  files: ThreadFiles,
  openElsewhere: () => void,
  answer: FeedCardAnswer | undefined,
  settles?: FeedCardMessage["settles"],
): FeedCardMessage {
  const { writer } = shown;
  const onOpen = writerOpen(agentId, writer);

  return {
    id: shown.id,
    writer: writer.agent
      ? {
          name: writer.name,
          agent: true,
          harness: agent.harness,
          manager:
            agent.face === undefined || agent.face === null
              ? undefined
              : { face: agent.face, working: false },
          onOpen,
        }
      : {
          name: writer.name,
          agent: false,
          id: writer.userId,
          picture: writer.slackPicture ?? pictureOf(writer.userId),
          onOpen,
        },
    at: shown.at,
    words: shown.words,
    typed: shown.typed,
    ...messageFiles(shown, files, openElsewhere),
    drawnMedia: shown.drawn.length > 0,
    stamp: answer?.stamp,
    answered: answer?.answered,
    values: answer?.values,
    settles,
    continues,
  };
}

function TaskThreadCard({
  entry,
  doors,
}: {
  readonly entry: FeedTaskThread<InboxAnyHolder, InboxRow>;
  readonly doors: FeedDoors;
}) {
  const { holder, item } = entry;
  const writerOpen = useWriterOpen();
  const agent = useShownAgent(item.agentId);
  const agentName = agent === undefined ? UNLISTED_AGENT : agentNameOf(agent);
  const harness = agent === undefined ? undefined : providerOf(agent.model);
  const { readerId, pictureOf, onOpenItem, onOpenLink, opened } = doors;
  const links = useRowLinkNames(item);
  const elsewhere = useThreadBoxClaimed(item.agentId, item.id);
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const stored = told?.stored === true;
  const storedMessages = useThreadMessages(stored ? item.id : undefined);
  const wholeMessages = useChosenInboxItemThread(stored ? undefined : item.id);

  const baseThread = useMemo(
    () => inboxRowThread(item.digest, stored ? storedMessages : wholeMessages),
    [item.digest, stored, storedMessages, wholeMessages],
  );

  const [earlierOpen, setEarlierOpen] = useState(() => doors.earlierOpened.has(entry.key));

  const older = useThreadOlder(
    item.id,
    earlierOpen ? holderWorkspaceId(holder) : undefined,
    baseThread,
  );

  const thread = useMemo(
    () => inboxThreadWithOlder(baseThread, older.messages),
    [baseThread, older.messages],
  );

  const managerFace = "agent" in holder ? holder.agent.face : undefined;
  const ready = !stored || storedMessages !== undefined;
  const [rootMessage, ...replyMessages] = thread;
  const lineRoot = rootMessage === undefined ? undefined : inboxLineMessage(rootMessage, readerId);
  const lineReplies = replyMessages.map((each) => inboxLineMessage(each, readerId));

  const lineThread: NewLineThread = {
    root: lineRoot,
    replies: lineReplies,
    unread: isUnread(item),
    readThrough:
      item.readThrough === undefined
        ? null
        : splittingReadThrough(
            lineRoot === undefined ? lineReplies : [lineRoot, ...lineReplies],
            item.readThrough,
          ),
  };

  const lineNow = doors.newLines.line(
    entry.key,
    ready,
    cardNewLineOf(lineThread),
    threadWroteThrough(lineThread),
  );

  const openAskId = openAskOf(thread)?.message.id;

  const slice = feedCardSlice({
    key: entry.key,
    ready,
    root: lineRoot,
    replies: replyMessages,
    lineOf: (each) => inboxLineMessage(each, readerId),
    lineNow,
    openAskId,
    earlierOpen,
    holds: doors.shownReplies,
  });

  const formatted = useMemo(
    () => inboxThreadMessages({ ...item, thread }, agentName, readerId),
    [item, thread, agentName, readerId],
  );

  const shownMessages = useMemo(() => {
    const byId = new Map(formatted.map((each) => [each.id, each] as const));
    const rootShown = rootMessage === undefined ? undefined : byId.get(rootMessage.id);

    return [
      ...(rootShown === undefined ? [] : [rootShown]),
      ...slice.shown.flatMap((each) => {
        const found = byId.get(each.id);

        return found === undefined ? [] : [found];
      }),
    ];
  }, [formatted, rootMessage, slice.shown]);

  const media = useMemo(
    () => [...messagesMedia(shownMessages), ...askCardMedia({ ...item, thread })],
    [shownMessages, item, thread],
  );

  const pending = useCallback(
    (itemId: string, attachmentId: string) => pendingThreadFile(itemId, attachmentId, thread),
    [thread],
  );

  const threadFiles = useThreadMedia(media.length === 0 ? undefined : item.id, media, pending);
  const { pictureSizes, sourceOf, retry } = threadFiles;

  const drawnPlayed = useMemo(
    () =>
      new Map(
        shownMessages.flatMap((message) =>
          message.drawn.flatMap(({ kind, attachmentId, marks }) =>
            kind === INBOX_MEDIA.VIDEO || kind === INBOX_MEDIA.AUDIO
              ? [[attachmentId, { kind, marks }] as const]
              : [],
          ),
        ),
      ),
    [shownMessages],
  );

  const drawnSizes = useMemo(
    () =>
      new Map(
        shownMessages.flatMap((message) =>
          message.drawn.flatMap((each) => {
            const size = carriedSize(each);

            return each.kind === INBOX_MEDIA.PICTURE && size !== undefined
              ? [[each.attachmentId, size] as const]
              : [];
          }),
        ),
      ),
    [shownMessages],
  );

  const openThreadOnWeb = useOpenThreadOnWeb(holderWorkspaceId(holder));

  const openOnWeb = useCallback(
    () => openThreadOnWeb({ taskId: holderTask(holder)?.id, itemId: item.id }),
    [openThreadOnWeb, holder, item.id],
  );

  const openOptionPage = useOpenOptionPage(holderWorkspaceId(holder), onOpenLink);
  const memberOf = useMemberFaces(holderWorkspaceId(holder));

  const itemWithThread = useMemo(() => rowItem(item, thread), [item, thread]);

  const resolves = useMemo(
    () => chatThreadAsk(itemWithThread, thread).resolves,
    [itemWithThread, thread],
  );

  const noteSaid = useMemo(() => inboxNoteSaid(itemWithThread), [itemWithThread]);

  const answerLinks = useMemo(
    () => ({ repository: holderRepository(holder), openLink: onOpenLink }),
    [holder, onOpenLink],
  );

  const answerDoors = useMemo<OptionMediaDoors>(
    () => ({
      source: sourceOf,
      retry,
      openPage: openOptionPage,
      openLink: onOpenLink,
      openVideoElsewhere: openOnWeb,
      repository: holderRepository(holder),
    }),
    [sourceOf, retry, openOptionPage, onOpenLink, openOnWeb, holder],
  );

  const answers = useMemo(
    () =>
      new Map(
        rowMessageParts(
          item,
          shownMessages,
          answerLinks,
          { files: threadFiles, openElsewhere: openOnWeb, openPage: openOptionPage },
          thread,
        ).map(({ message, parts }) => [message.id, parts] as const),
      ),
    [item, shownMessages, answerLinks, threadFiles, openOnWeb, openOptionPage, thread],
  );

  const pictureSource = useCallback(
    (written: string): PictureRef | null | undefined => {
      const named = inboxAttachmentOf(inboxPictureDestination(written));

      return named === undefined || named.itemId !== item.id
        ? written
        : sourceOf(named.attachmentId);
    },
    [item.id, sourceOf],
  );

  const pictureSize = useCallback(
    (written: string): ImageDimensions | undefined => {
      const named = inboxAttachmentOf(inboxPictureDestination(written));

      return named === undefined || named.itemId !== item.id
        ? undefined
        : (pictureSizes.get(named.attachmentId) ?? drawnSizes.get(named.attachmentId));
    },
    [item.id, pictureSizes, drawnSizes],
  );

  const retryPicture = useCallback(
    (written: string) => {
      const named = inboxAttachmentOf(inboxPictureDestination(written));

      if (named !== undefined && named.itemId === item.id) retry(named.attachmentId);
    },
    [item.id, retry],
  );

  const videoAt = useCallback(
    (written: string): MarkdownVideo | undefined => {
      const named = inboxAttachmentOf(inboxPictureDestination(written));
      const played = named?.itemId === item.id ? drawnPlayed.get(named.attachmentId) : undefined;

      if (named === undefined || played === undefined) return undefined;

      return {
        source: sourceOf(named.attachmentId),
        label: PLAYED_LABEL[played.kind],
        audio: played.kind === INBOX_MEDIA.AUDIO,
        ...(played.marks === undefined ? undefined : { marks: played.marks }),
        onOpenElsewhere: openOnWeb,
        onRetry: () => retry(named.attachmentId),
      };
    },
    [item.id, drawnPlayed, sourceOf, openOnWeb, retry],
  );

  const drawn = useMemo(() => {
    const byId = new Map(formatted.map((each) => [each.id, each] as const));
    const writer: FeedAgentWriter = { name: agentName, harness, face: managerFace };
    const newAtId = slice.newAt === undefined ? undefined : slice.shown[slice.newAt]?.id;

    const bareResolvesAfter = new Map<string, ChatAskResolve[]>();

    for (const resolve of resolves) {
      if (resolve.note !== undefined) continue;
      const stands = thread.findLast((each) => each.createdAt <= resolve.at) ?? thread[0];

      if (stands !== undefined) {
        bareResolvesAfter.set(stands.id, [...(bareResolvesAfter.get(stands.id) ?? []), resolve]);
      }
    }

    const resolveRow = (resolve: ChatAskResolve): FeedCardMessage => {
      const userId = resolve.closer?.userId;
      const resolvedAsk = threadResolvedAsk(thread, resolve.key);

      return {
        id: resolve.id,
        writer: {
          name: chatResolveShown(resolve, {
            agentName,
            readerId,
            memberName: (id) => memberOf(id)?.name,
          }).who.name,
          agent: false,
          id: userId,
          picture: pictureOf(userId),
          onOpen: writerOpen(item.agentId, { agent: false, userId }),
        },
        at: resolve.at,
        words: "",
        ...answeredParts(
          { stamp: undefined, values: undefined },
          resolvedAsk === undefined
            ? undefined
            : { ask: resolvedAsk, draft: EMPTY_INBOX_DRAFT, folded: true },
          { title: storedTitle(item.title), links: answerLinks, doors: answerDoors },
        ),
        settles: SETTLED_SAID.RESOLVED,
      };
    };

    const hasEarlier =
      slice.skipped > 0 ||
      (earlierOpen && (older.load !== undefined || older.loading || older.failed));

    const run = [
      ...(rootMessage === undefined
        ? []
        : [{ key: rootMessage.id, mark: inboxRunMark(rootMessage) }]),
      ...(hasEarlier ? [undefined] : []),
      ...slice.shown.flatMap((each, at) => [
        ...(at === slice.newAt ? [undefined] : []),
        ...(noteSaid.has(each.id)
          ? [undefined, { key: each.id, mark: inboxRunMark(each) }, undefined]
          : [{ key: each.id, mark: inboxRunMark(each) }]),
        ...((bareResolvesAfter.get(each.id)?.length ?? 0) > 0 ? [undefined] : []),
      ]),
    ];

    const opens = chatRunOpens(run.map((each) => each?.mark));

    const continuing = new Set(
      run.flatMap((each, at) => (each === undefined || opens[at] !== false ? [] : [each.key])),
    );

    const rootShown = rootMessage === undefined ? undefined : byId.get(rootMessage.id);

    const rootResolves =
      rootMessage === undefined
        ? []
        : (bareResolvesAfter.get(rootMessage.id) ?? []).map(resolveRow);

    const replies: FeedCardMessage[] = [
      ...(hasEarlier ? [] : rootResolves),
      ...slice.shown.flatMap((each): FeedCardMessage[] => {
        const shown = byId.get(each.id);
        const after = (bareResolvesAfter.get(each.id) ?? []).map(resolveRow);

        return shown === undefined
          ? after
          : [
              itemCardMessage(
                shown,
                item.agentId,
                writer,
                pictureOf,
                writerOpen,
                continuing.has(each.id),
                threadFiles,
                openOnWeb,
                answers.get(shown.id),
                noteSaid.get(shown.id),
              ),
              ...after,
            ];
      }),
    ];

    const at = newAtId === undefined ? -1 : replies.findIndex((each) => each.id === newAtId);

    return {
      root:
        rootShown === undefined
          ? undefined
          : itemCardMessage(
              rootShown,
              item.agentId,
              writer,
              pictureOf,
              writerOpen,
              false,
              threadFiles,
              openOnWeb,
              answers.get(rootShown.id),
              noteSaid.get(rootShown.id),
            ),
      replies,
      newAt: at < 0 ? undefined : at,
    };
  }, [
    formatted,
    item.agentId,
    item.title,
    agentName,
    readerId,
    memberOf,
    harness,
    managerFace,
    pictureOf,
    writerOpen,
    rootMessage,
    slice,
    resolves,
    noteSaid,
    thread,
    answerLinks,
    answerDoors,
    earlierOpen,
    older.load,
    older.loading,
    older.failed,
    threadFiles,
    openOnWeb,
    answers,
  ]);

  const earlier: FeedCardEarlier | undefined =
    slice.skipped > 0
      ? {
          count: slice.skipped,
          onOpen: () => {
            doors.earlierOpened.add(entry.key);
            setEarlierOpen(true);
          },
        }
      : earlierOpen && (older.load !== undefined || older.loading || older.failed)
        ? {
            count: 1,
            busy: older.loading,
            failed: older.failed,
            onOpen: older.failed ? older.retry : (older.load ?? (() => undefined)),
          }
        : undefined;

  const open = useCallback(() => {
    opened(entry.key);
    onOpenItem(item.id);
  }, [opened, onOpenItem, entry.key, item.id]);

  const removeDue = useMemo(
    () =>
      entry.due
        ? lettingGo(doors.reminders, item.id, doors.remind.removeDue({ itemIds: [item.id] }))
        : undefined,
    [entry.due, doors.remind, doors.reminders, item],
  );

  const reminder = feedReminderMark(entry, removeDue?.onPress);
  const ranked = doors.marks?.get(entry.key);

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <FeedCard
        title={storedTitle(item.title, links)}
        place={holderName(holder)}
        mark={holderMark(holder)}
        standing={feedStanding(entry, doors)}
        unread={entry.unread}
        need={ranked?.reason ?? needWords(entry, reminder)}
        reminder={reminder}
        at={entry.activityAt}
        root={drawn.root}
        replies={drawn.replies}
        newAboveRoot={slice.newAboveRoot}
        newAt={drawn.newAt}
        earlier={earlier}
        repository={holderRepository(holder)}
        onOpenLink={onOpenLink}
        pictureSource={pictureSource}
        pictureSize={pictureSize}
        onRetryPicture={retryPicture}
        videoAt={videoAt}
        onInView={doors.inView(entry.key)}
        onOpenThread={open}
        foot={(seen) => (
          <FeedFootSlot
            seen={seen}
            asking={entry}
            readerId={readerId}
            elsewhere={elsewhere}
            onOpenThread={open}
            box={(press, asked) => (
              <ItemCardBox
                key={item.id}
                itemId={item.id}
                agentName={agentName}
                asked={asked !== undefined}
                press={press}
              />
            )}
          />
        )}
      />
    </PicturesProvider>
  );
}

function goingIn(sent: ManagerChatSending, root: string): boolean {
  return sent.threadRoot === root && sent.refused === undefined;
}

function sendingMessage(
  sent: ManagerChatSending,
  agentId: string,
  readerId: string | undefined,
  memberOf: ReturnType<typeof useMemberFaces>,
): ManagerThreadMessage {
  return {
    agentId,
    id: sent.clientKey,
    seq: 0,
    clientKey: sent.clientKey,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: readerId ?? null,
    authorName: (readerId === undefined ? undefined : memberOf(readerId)?.name) ?? "",
    text: sent.text,
    attachments: sendingChatAttachments(sent.attachments),
    threadRoot: sent.threadRoot ?? null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: sent.sentAt,
    editedAt: null,
  };
}

function chatPictureMedia(
  picture: ChatCardPicture,
  refOf: ReturnType<typeof usePictures>["refOf"],
  retry: ReturnType<typeof usePictures>["retry"],
): Extract<ThreadMedia, { readonly kind: typeof THREAD_MEDIA.PICTURE }> {
  const { key, source, alt, size } = picture;
  const { pictureId } = source;

  return pictureId === undefined
    ? { kind: THREAD_MEDIA.PICTURE, key, source: source.url, alt, size }
    : {
        kind: THREAD_MEDIA.PICTURE,
        key,
        source: refOf(pictureId),
        onRetry: () => retry(pictureId),
        alt,
        size,
      };
}

function chatPictures(
  placed: ReturnType<typeof chatCardPictures>,
  refOf: ReturnType<typeof usePictures>["refOf"],
  retry: ReturnType<typeof usePictures>["retry"],
): Pick<ThreadMessage, "media" | "wordPictures" | "wordPicture"> {
  const { wordPictures } = placed;

  const wordPicture = (name: string): MarkdownWordPicture | undefined => {
    const picture = wordPictures?.get(name);

    if (picture === undefined) return undefined;
    const { source, onRetry } = chatPictureMedia(picture, refOf, retry);

    return { source, onRetry };
  };

  return {
    media: placed.pictures.map((picture) => chatPictureMedia(picture, refOf, retry)),
    wordPictures,
    wordPicture,
  };
}

function chatCardMessage(
  message: ManagerThreadMessage,
  agentId: string,
  manager: { readonly name: string; readonly face: ManagerThreadView["managerFace"] },
  pictureOf: PictureOf,
  writerOpen: ReturnType<typeof useWriterOpen>,
  continues: boolean,
  placed: ReturnType<typeof chatCardPictures>,
  refOf: ReturnType<typeof usePictures>["refOf"],
  retry: ReturnType<typeof usePictures>["retry"],
  answered: ChatCardAnswer,
): FeedCardMessage {
  const agent = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const userId = message.authorUserId ?? undefined;
  const onOpen = writerOpen(agentId, { agent, userId });
  const renderedPictures = placed.pictures.length + (placed.wordPictures?.size ?? 0);
  const remainingFiles = Math.max(0, message.attachments.length - renderedPictures);

  return {
    id: message.id,
    writer: agent
      ? {
          name: manager.name,
          agent: true,
          manager: manager.face === null ? undefined : { face: manager.face, working: false },
          onOpen,
        }
      : {
          name: message.authorName,
          agent: false,
          id: userId,
          picture: pictureOf(userId),
          onOpen,
        },
    at: message.createdAt,
    words: placed.words,
    typed: !agent,
    ...chatPictures(placed, refOf, retry),
    files: remainingFiles === 0 ? undefined : remainingFiles,
    ...answered.parts,
    settles: answered.settles,
    continues,
  };
}

interface ChatCardAnswer {
  readonly parts: FeedCardAnswer;
  readonly settles: FeedCardMessage["settles"];
}

interface ChatCardAskMedia {
  readonly doors: OptionMediaDoors;
  readonly scope: (drawn: ReactNode) => ReactNode;
}

const NO_CHAT_ANSWER: ChatCardAnswer = { parts: {}, settles: undefined };

interface ChatShownAnswer {
  readonly answer: ChatAnswerShown | undefined;
  readonly settles: FeedCardMessage["settles"];
}

function chatCardAnswer(
  shown: ChatShownAnswer,
  links: RowMessageLinks,
  media: (itemId: string) => ChatCardAskMedia,
): ChatCardAnswer {
  const { answer, settles } = shown;

  if (answer === undefined) return { parts: {}, settles };
  const itemId = answer.ask?.itemId;
  const held = itemId === undefined ? undefined : media(itemId);
  const parts = chatAnswerParts(answer, links, held?.doors);

  return {
    parts: {
      ...parts,
      answered:
        held === undefined || parts.answered === undefined
          ? parts.answered
          : held.scope(parts.answered),
    },
    settles,
  };
}

function openedEarlierOf(
  held: readonly ManagerChatLiveMessage[],
  thread: ManagerThreadView,
  recent: readonly ManagerThreadMessage[],
  latest: readonly ManagerThreadMessage[],
): readonly ManagerThreadMessage[] {
  const drawn = new Set(latest.map((reply) => reply.id));

  const oldest =
    recent.length === 0 ? Number.POSITIVE_INFINITY : Math.min(...recent.map((reply) => reply.seq));

  return held
    .filter(
      (message) =>
        message.threadRoot === thread.rootId && message.seq < oldest && !drawn.has(message.id),
    )
    .toSorted((one, other) => one.seq - other.seq)
    .map((message): ManagerThreadMessage => ({ ...message, agentId: thread.agentId }));
}

function ManagerThreadCard({
  entry,
  doors,
}: {
  readonly entry: FeedManagerThread<InboxAnyHolder, InboxRow>;
  readonly doors: FeedDoors;
}) {
  const { asks } = entry;
  const writerOpen = useWriterOpen();
  const links = useTitleLinkNames(asks[0]?.item.title ?? "");
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const hostActs = useHostActs();
  const { readerId, pictureOf, onOpenLink } = doors;
  const { agentId, rootId } = entry.thread;
  const manager = useAgentRow(agentId);
  const memberOf = useMemberFaces(manager?.workspaceId);
  const chatSelect = useMemo(() => selectManagerChat(agentId), [agentId]);
  const chat = useQuery({ ...appStateQuery, select: chatSelect }).data?.rows;
  const [earlierOpen, setEarlierOpen] = useState(() => doors.earlierOpened.has(entry.key));
  const threadHeld = useManagerChatThread(agentId, earlierOpen ? rootId : undefined);
  const retryThread = useManagerChatThreadRetry(agentId, rootId);
  const threadSelect = useMemo(() => selectManagerChatThread(agentId, rootId), [agentId, rootId]);
  const cachedThreadRead = useQuery({ ...appStateQuery, select: threadSelect }).data?.rows;
  const threadRead = heldValue(threadHeld) ?? cachedThreadRead;
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);

  const read = useMemo(
    () => cardThreadOf(entry.thread, chat?.messages, threadRead, readerId),
    [entry.thread, chat?.messages, threadRead, readerId],
  );

  const name = read.managerTitle ?? UNNAMED_MANAGER;

  const held = useMemo(
    () => [...read.askedEarlier, ...read.replies].toSorted((one, other) => one.seq - other.seq),
    [read.askedEarlier, read.replies],
  );

  const askingIds = useMemo(() => {
    const askMessages = new Set(
      asks.flatMap(({ item }) => {
        if (rowAsk(item, readerId) === undefined) return [];
        const messageId = chatAskMessage(item);

        return messageId === undefined ? [] : [messageId];
      }),
    );

    const first = held.findIndex((reply) => askMessages.has(reply.id));

    return new Set(first < 0 ? [] : held.slice(first).map((reply) => reply.id));
  }, [asks, held, readerId]);

  const drawable = useMemo(
    () => held.filter((reply) => askingIds.has(reply.id) || read.replies.includes(reply)),
    [held, askingIds, read.replies],
  );

  const lineThread: NewLineThread = {
    root: threadLineMessage(read.root, readerId),
    replies: drawable.map((each) => threadLineMessage(each, readerId)),
    replyCount: read.replyCount,
    unread: read.unread,
    readThrough: read.readThrough,
    wroteAt: wroteThroughOf([
      ...held.map((each) => threadLineMessage(each, readerId)),
      ...asks.flatMap(({ item }) =>
        item.digest.tail.map((each) => inboxLineMessage(each, readerId)),
      ),
    ]),
  };

  const lineNow = doors.newLines.line(
    entry.key,
    true,
    cardNewLineOf(lineThread),
    threadWroteThrough(lineThread),
  );

  const newFrom = cardNewFrom(
    read.root,
    read.replies.map((each) => threadLineMessage(each, readerId)),
    lineNow,
  );

  const from = newFrom ?? read.replies.length;
  const tail = read.replies.slice(Math.max(0, from - 1));

  const kept = doors.shownReplies.shown(entry.key, true, tail, {
    count: tail.length,
    partial: true,
  });

  const { shown, pending } = useMemo(() => {
    const newest = new Map(held.map((reply) => [reply.id, reply]));
    const keptIds = new Set(kept.map((reply) => reply.id));

    const latest = [
      ...held.filter((reply) => askingIds.has(reply.id) && !keptIds.has(reply.id)),
      ...kept.map((reply) => newest.get(reply.id) ?? reply),
    ].toSorted((one, other) => one.seq - other.seq);

    const replies = earlierOpen
      ? [
          ...openedEarlierOf(
            withThreadReplies(
              withThreadReplies(chat?.messages, threadMessagesOf(threadRead)),
              held,
            ),
            read,
            kept,
            latest,
          ),
          ...latest,
        ].toSorted((one, other) => one.seq - other.seq)
      : latest;

    const landed = threadClientKeys(read);

    const going = (chat?.sending ?? [])
      .filter((sent) => goingIn(sent, rootId) && !landed.has(sent.clientKey))
      .map((sent) => sendingMessage(sent, agentId, readerId, memberOf));

    return { shown: replies, pending: going };
  }, [
    held,
    kept,
    askingIds,
    earlierOpen,
    chat?.messages,
    chat?.sending,
    threadRead,
    read,
    rootId,
    agentId,
    readerId,
    memberOf,
  ]);

  const newAboveRoot = newFrom === 0;

  const newAt =
    newFrom === undefined || newFrom === 0
      ? undefined
      : newLineAt(
          shown.map((each) => threadLineMessage(each, readerId)),
          lineNow,
        );

  const earlierCount = Math.max(0, read.replyCount - shown.length);
  const earlierBefore = threadRead?.gaps?.[0]?.above ?? threadRead?.before;
  const earlierFailed = earlierOpen && threadHeld.standing === HELD_STANDING.NEVER_FAILED;

  const earlierReading =
    earlierOpen && earlierCount > 0 && threadRead === undefined && !earlierFailed;

  const earlierFolded =
    earlierOpen && threadRead !== undefined && earlierBefore === undefined ? 0 : earlierCount;

  const readEarlier = useCallback(() => {
    if (!earlierOpen) {
      doors.earlierOpened.add(entry.key);
      setEarlierOpen(true);

      return;
    }

    if (earlierFailed) {
      retryThread();

      return;
    }

    if (earlierBefore === undefined || olderBusy) return;
    setOlderBusy(true);
    setOlderFailed(false);
    hostActs[ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER]({
      agentId,
      root: rootId,
      before: earlierBefore,
    }).then(
      (answer) => {
        setOlderBusy(false);

        if ("failure" in answer) setOlderFailed(true);
      },
      () => {
        setOlderBusy(false);
        setOlderFailed(true);
      },
    );
  }, [
    earlierOpen,
    doors.earlierOpened,
    entry.key,
    earlierFailed,
    retryThread,
    earlierBefore,
    olderBusy,
    hostActs,
    agentId,
    rootId,
  ]);

  const earlier: FeedCardEarlier | undefined =
    earlierFolded > 0 || earlierReading || olderBusy || earlierFailed || olderFailed
      ? {
          count: earlierFolded,
          busy: earlierReading || olderBusy,
          failed: earlierFailed || olderFailed,
          onOpen: readEarlier,
        }
      : undefined;

  const allReplies = useMemo(() => [...shown, ...pending], [shown, pending]);

  const pictured = useMemo(
    () =>
      new Map([read.root, ...allReplies].map((message) => [message.id, chatCardPictures(message)])),
    [read.root, allReplies],
  );

  const pictureIds = useMemo(
    () =>
      [...pictured.values()].flatMap(({ pictures, wordPictures }) =>
        [...pictures, ...(wordPictures?.values() ?? [])].flatMap(({ source }) =>
          source.pictureId === undefined ? [] : [source.pictureId],
        ),
      ),
    [pictured],
  );

  const { refOf, retry } = usePictures(PICTURE_OWNER.AGENT, agentId, pictureIds);

  const entryAskRows = useMemo(
    () =>
      new Map(
        asks.flatMap(({ item }) => {
          const messageId = chatAskMessage(item);

          return messageId === undefined ? [] : [[messageId, item] as const];
        }),
      ),
    [asks],
  );

  const askIds = useMemo(() => [...entryAskRows.values()].map(({ id }) => id), [entryAskRows]);
  const askKept = useThreadsMessages(askIds);

  const askThreads = useMemo(
    () =>
      mergedChatThreadAsks(entryAskRows, threadRead?.asks, agentId, (itemId) =>
        askKept.get(itemId),
      ).map(({ row: item, messages: thread }) => ({
        item,
        thread,
        shown: inboxThreadMessages({ ...item, thread }, name, readerId),
      })),
    [entryAskRows, threadRead?.asks, agentId, askKept, name, readerId],
  );

  const askMedia = useMemo(
    () =>
      askThreads.map(({ item, thread, shown }) => ({
        itemId: item.id,
        media: [...messagesMedia(shown), ...askCardMedia({ ...item, thread })],
      })),
    [askThreads],
  );

  const askFiles = useThreadsMedia(askMedia);
  const openAskOnWeb = useOpenThreadOnWeb(manager?.workspaceId);
  const openAskPage = useOpenOptionPage(manager?.workspaceId, onOpenLink);

  const askLinks = useMemo(
    () => ({ repository: manager?.repository, openLink: onOpenLink }),
    [manager?.repository, onOpenLink],
  );

  const askScope = useCallback(
    (itemId: string): ChatCardAskMedia => {
      const files = askFiles(itemId);

      return {
        doors: {
          source: files.sourceOf,
          retry: files.retry,
          openPage: openAskPage,
          openLink: onOpenLink,
          openVideoElsewhere: () => openAskOnWeb({ taskId: undefined, itemId }),
          repository: manager?.repository,
        },
        scope: (drawn) => (
          <PicturesProvider
            owner={PICTURE_OWNER.INBOX}
            ownerId={itemId}
            kind={PRODUCT_PICTURE_KIND.INBOX}
          >
            {drawn}
          </PicturesProvider>
        ),
      };
    },
    [askFiles, openAskPage, onOpenLink, openAskOnWeb, manager?.repository],
  );

  const inboxReplies = useMemo(
    () =>
      new Map(
        askThreads.flatMap(({ item, thread, shown }) =>
          rowMessageParts(
            item,
            shown,
            askLinks,
            {
              files: askFiles(item.id),
              openElsewhere: () => openAskOnWeb({ taskId: undefined, itemId: item.id }),
              openPage: openAskPage,
              scope: askScope(item.id).scope,
            },
            thread,
          ).map(({ message, parts }) => [message.id, { item, shown: message, parts }] as const),
        ),
      ),
    [askThreads, askLinks, askFiles, openAskOnWeb, openAskPage, askScope],
  );

  const lines = useMemo(
    () =>
      feedThreadLines(
        { root: read.root, replies: allReplies, replyCount: read.replyCount + pending.length },
        [read.root, ...held, ...pending],
        askThreads.map(({ item, thread }) => chatThreadAsk(item, thread)),
      ),
    [read.root, allReplies, read.replyCount, pending, held, askThreads],
  );

  const drawn = useMemo(() => {
    const writer = { name, face: read.managerFace };
    const agentWriter: FeedAgentWriter = writer;
    const newAtId = newAt === undefined ? undefined : allReplies[newAt]?.id;

    const replyLines = lines.flatMap((line) =>
      line.kind === CHAT_THREAD_LINE.QUIET ||
      (line.kind === CHAT_THREAD_LINE.CHAT && line.message.id === read.root.id)
        ? []
        : [line],
    );

    const lineKey = (line: (typeof replyLines)[number]) =>
      line.kind === CHAT_THREAD_LINE.RESOLVED ? line.resolve.id : line.message.id;

    const run = [
      { key: read.root.id, mark: read.root },
      ...(earlier !== undefined ? [undefined] : []),
      ...replyLines.flatMap((line) => {
        const key = lineKey(line);
        const ruled = key === newAtId ? [undefined] : [];

        if (line.kind !== CHAT_THREAD_LINE.CHAT) return [...ruled, undefined];

        return chatLineSettled(line) === undefined
          ? [...ruled, { key, mark: line.message }]
          : [...ruled, undefined, { key, mark: line.message }, undefined];
      }),
    ];

    const opens = chatRunOpens(run.map((each) => each?.mark));

    const continuing = new Set(
      run.flatMap((each, at) => (each === undefined || opens[at] !== false ? [] : [each.key])),
    );

    const chatMessage = (
      message: ManagerThreadMessage,
      answered: ChatCardAnswer,
    ): FeedCardMessage =>
      chatCardMessage(
        message,
        agentId,
        writer,
        pictureOf,
        writerOpen,
        continuing.has(message.id),
        pictured.get(message.id) ?? chatCardPictures(message),
        refOf,
        retry,
        answered,
      );

    const inboxMessage = (
      messageId: string,
      settles: FeedCardMessage["settles"],
    ): readonly FeedCardMessage[] => {
      const reply = inboxReplies.get(messageId);

      if (reply === undefined) return [];
      const { item, shown, parts } = reply;

      return [
        {
          ...itemCardMessage(
            shown,
            item.agentId,
            agentWriter,
            pictureOf,
            writerOpen,
            false,
            askFiles(item.id),
            () => openAskOnWeb({ taskId: undefined, itemId: item.id }),
            {
              ...parts,
              answered:
                parts.answered === undefined ? undefined : askScope(item.id).scope(parts.answered),
            },
          ),
          settles,
        },
      ];
    };

    const replies = replyLines.flatMap((line): readonly FeedCardMessage[] => {
      if (line.kind === CHAT_THREAD_LINE.CHAT) {
        return [
          chatMessage(
            line.message,
            chatCardAnswer(
              {
                answer: chatAnswerShown({ ...chatLineAnswer(line), message: line.message }),
                settles: chatLineSettled(line),
              },
              askLinks,
              askScope,
            ),
          ),
        ];
      }

      if (line.kind === CHAT_THREAD_LINE.INBOX) return inboxMessage(line.message.id, undefined);

      const { resolve } = line;

      if (resolve.note !== undefined) return inboxMessage(resolve.note.id, SETTLED_SAID.RESOLVED);

      const userId = resolve.closer?.userId;

      return [
        {
          id: resolve.id,
          writer: {
            name: chatResolveShown(resolve, {
              agentName: name,
              readerId,
              memberName: () => undefined,
            }).who.name,
            agent: false,
            id: userId,
            picture: pictureOf(userId),
            onOpen: writerOpen(agentId, { agent: false, userId }),
          },
          at: resolve.at,
          words: "",
          ...chatCardAnswer(
            {
              answer: chatAnswerShown({
                askItem: line.item,
                askThread: line.thread,
                resolve,
                message: {},
              }),
              settles: SETTLED_SAID.RESOLVED,
            },
            askLinks,
            askScope,
          ).parts,
          settles: SETTLED_SAID.RESOLVED,
        },
      ];
    });

    const at = newAtId === undefined ? -1 : replies.findIndex((each) => each.id === newAtId);

    return {
      root: chatMessage(read.root, NO_CHAT_ANSWER),
      replies,
      newAt: at < 0 ? undefined : at,
    };
  }, [
    lines,
    allReplies,
    agentId,
    name,
    readerId,
    read.managerFace,
    read.root,
    earlier,
    newAt,
    pictureOf,
    writerOpen,
    pictured,
    refOf,
    retry,
    inboxReplies,
    askFiles,
    askLinks,
    askScope,
    openAskOnWeb,
  ]);

  const open = () => {
    doors.opened(entry.key);
    router.push({
      pathname: onOwnTab(MANAGER_THREAD_ROUTE),
      params: { id: agentId, root: rootId },
    });
  };

  const removeDue = entry.due
    ? lettingGo(
        doors.reminders,
        entry.key,
        doors.remind.removeDue({
          itemIds: dueItemIds(entry),
          thread: threadReminderDue(read, Date.now())
            ? { agentId, rootId, remindAt: entry.remindAt, asks: asks.map(({ item }) => item) }
            : undefined,
        }),
      )
    : undefined;

  const reminder = feedReminderMark(entry, removeDue?.onPress);

  const asking = asks.findLast(({ item }) => rowAsk(item, readerId) !== undefined);
  const chatElsewhere = useThreadBoxClaimed(agentId, rootId);
  const askElsewhere = useThreadBoxClaimed(asking?.item.agentId ?? agentId, asking?.item.id ?? "");
  const elsewhere = chatElsewhere || askElsewhere;
  const ranked = doors.marks?.get(entry.key);

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.AGENT}
      ownerId={agentId}
      kind={PRODUCT_PICTURE_KIND.AGENT}
    >
      <FeedCard
        title={feedEntryTitle(entry, links) ?? name}
        place={name}
        mark={{ face: read.managerFace ?? undefined }}
        standing={feedStanding(entry, doors)}
        unread={entry.unread}
        need={ranked?.reason ?? needWords(entry, reminder)}
        reminder={reminder}
        at={entry.activityAt}
        root={drawn.root}
        replies={drawn.replies}
        newAboveRoot={newAboveRoot}
        newAt={drawn.newAt}
        earlier={earlier}
        repository={manager?.repository}
        onOpenLink={onOpenLink}
        onInView={doors.inView(entry.key)}
        onOpenThread={open}
        foot={(seen) => (
          <FeedFootSlot
            seen={seen}
            asking={asking}
            readerId={readerId}
            elsewhere={elsewhere}
            onOpenThread={open}
            box={(press, asked) =>
              asked === undefined ? (
                <ChatThreadBox key={rootId} agentId={agentId} root={rootId} />
              ) : (
                <ManagerAskBox
                  key={asked.item.id}
                  agentId={agentId}
                  root={rootId}
                  itemId={asked.item.id}
                  agentName={name}
                  press={press}
                />
              )
            }
          />
        )}
      />
    </PicturesProvider>
  );
}

function holderMark(holder: InboxAnyHolder): FeedPlaceMark {
  if ("task" in holder) return { status: holder.task.status };

  return { face: holder.agent.face, harness: providerOf(holder.agent.model) };
}

function AgentFailedCard({
  entry,
  doors,
}: {
  readonly entry: Extract<PhoneFeedEntry, { readonly kind: typeof FEED_ENTRY.AGENT_FAILED }>;
  readonly doors: FeedDoors;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const { agent } = entry;
  const task = useTaskRow(agent.taskId ?? undefined);

  return (
    <FeedNotice
      title={task?.name ?? agentNameOf(agent)}
      agent={{ face: agent.face ?? undefined, harness: providerOf(agent.model) }}
      words={INBOX_FEED_WORDS.AGENT_FAILED}
      at={entry.failedAt}
      onOpen={() => router.push(onOwnTab(iosAgentRoute(agent.id)))}
      onInView={doors.inView(entry.key)}
    />
  );
}

function itemsOf(entry: PhoneFeedEntry): readonly InboxRow[] {
  return feedEntryRead(entry).items;
}

type MarkAgent = Parameters<ReturnType<typeof useHostActs>[typeof ACT_KIND.AGENTS_MARK_READ]>[0];

function useMarkAgent(): (marked: MarkAgent) => void {
  const hostActs = useHostActs();
  const write = useWrite();

  return useCallback(
    (marked: MarkAgent) => {
      const send = () => hostActs[ACT_KIND.AGENTS_MARK_READ](marked);

      const refused = (answer: Awaited<ReturnType<typeof send>>) =>
        "failure" in answer ? MARK_REFUSED : undefined;

      if (marked.thread === undefined) {
        void write(send, { refused, retry: true });

        return;
      }

      void write(send, {
        refused,
        retry: true,
        subject: { kind: WRITE_SUBJECT.THREAD_READ, id: marked.thread },
      });
    },
    [hostActs, write],
  );
}

function useFeedSettle(readerId: string | undefined): FeedSettleAction {
  const acts = useInboxActs();
  const hostActs = useHostActs();
  const write = useWrite();
  const markAgent = useMarkAgent();

  return useCallback(
    (entry: PhoneFeedEntry) => {
      const mark = feedEntryMark(entry, readerId, Date.now());

      if (mark?.settle === undefined) return undefined;
      const { label, settle } = mark;
      const action = { label, symbol: GLYPH.RESOLVED, tone: ROW_ACTION_TONE.DONE };

      if (settle.kind === FEED_SETTLE.MARK_DONE) {
        if (entry.kind !== FEED_ENTRY.MANAGER_THREAD) return undefined;
        const { agentId, rootId } = entry.thread;

        const send = () =>
          hostActs[ACT_KIND.AGENTS_DONE_THREAD]({ agentId, thread: rootId, done: true });

        return {
          ...action,
          onPress: () => {
            lowerKeyboard();

            if (entry.unread) markAgent({ agentId, readMark: READ_MARK.READ, thread: rootId });
            void write(send, {
              refused: (answer) => ("failure" in answer ? DONE_REFUSED : undefined),
              retry: true,
              subject: { kind: WRITE_SUBJECT.THREAD_DONE, id: rootId },
            });
          },
        };
      }

      const { items } = settle;
      const [only] = items;

      return {
        ...action,
        onPress: () => {
          lowerKeyboard();

          if (items.length === 1 && only !== undefined) acts.resolve(only);
          else acts.resolveMany(items);
        },
      };
    },
    [readerId, acts, hostActs, write, markAgent],
  );
}

function useFeedSwipes(settle: FeedSettleAction): (entry: PhoneFeedEntry) => FeedSwipes {
  const acts = useInboxActs();
  const markAgent = useMarkAgent();

  return useCallback(
    (entry: PhoneFeedEntry) => {
      const read = () => {
        acts.readEach(itemsOf(entry));
        clearDue(dueItemIds(entry), acts.remindMany);

        if (entry.kind === FEED_ENTRY.MANAGER_THREAD)
          markAgent({
            agentId: entry.thread.agentId,
            readMark: READ_MARK.READ,
            thread: entry.thread.rootId,
          });

        if (entry.kind === FEED_ENTRY.AGENT_FAILED)
          markAgent({ agentId: entry.agent.id, readMark: READ_MARK.READ });
      };

      const unread =
        entry.kind === FEED_ENTRY.TASK_THREAD
          ? () => acts.mark(entry.item, true)
          : entry.kind === FEED_ENTRY.MANAGER_THREAD
            ? () => {
                const latest = entry.thread.replies.at(-1) ?? entry.thread.root;
                markAgent({
                  agentId: entry.thread.agentId,
                  readMark: READ_MARK.UNREAD,
                  thread: entry.thread.rootId,
                  unreadFrom: { messageId: latest.id, sentAt: latest.createdAt },
                });
              }
            : undefined;

      const toggle = entry.unread ? read : unread;
      const settled = settle(entry);

      return {
        leading:
          toggle === undefined
            ? []
            : [
                {
                  label: entry.unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
                  symbol: entry.unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
                  tone: ROW_ACTION_TONE.READ,
                  onPress: toggle,
                },
              ],
        trailing: settled === undefined ? [] : [settled],
      };
    },
    [acts, markAgent, settle],
  );
}

const FeedEntryCard = memo(function FeedEntryCard({
  entry,
  doors,
}: {
  readonly entry: PhoneFeedEntry;
  readonly doors: FeedDoors;
}) {
  if (entry.kind === FEED_ENTRY.TASK_THREAD) return <TaskThreadCard entry={entry} doors={doors} />;

  if (entry.kind === FEED_ENTRY.MANAGER_THREAD)
    return <ManagerThreadCard entry={entry} doors={doors} />;

  return <AgentFailedCard entry={entry} doors={doors} />;
});

function laterRemoveDue(
  removeDue: ReturnType<typeof useRemind>["removeDue"],
  later: Pick<Later, "clearDue">,
): ReturnType<typeof useRemind>["removeDue"] {
  return (on) => {
    const kept = removeDue(on);
    const { thread } = on;

    const onDue = (subject: LaterKnownSubject) =>
      (subject.itemId !== null && on.itemIds.includes(subject.itemId)) ||
      (thread !== undefined &&
        subject.agentId === thread.agentId &&
        (subject.chatId === thread.rootId || subject.threadRoot === thread.rootId));

    return {
      ...kept,
      onPress: () => {
        if (!later.clearDue(onDue)) kept.onPress();
      },
    };
  };
}

export function InboxFeedList({
  sections,
  readerId,
  workspaceId,
  onOpenItem,
  onRefresh,
  empty,
  later,
  removeDue,
  catchUp,
  failure,
  onAtEnd,
  scopes,
  order,
  notice,
  marks,
}: {
  readonly sections: readonly FeedListSection<PhoneFeedEntry>[];
  readonly scopes?: ListScopes | undefined;
  readonly order?: ListScopes | undefined;
  readonly notice?: ReactNode | undefined;
  readonly marks?: ReadonlyMap<string, PriorityMark> | undefined;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onOpenItem: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly empty: ReactNode | undefined;
  readonly later: Pick<Later, "clearDue">;
  readonly removeDue: ReturnType<typeof useRemind>["removeDue"];
  readonly catchUp?: FeedCatchUp | undefined;
  readonly failure: FeedReadFailure | undefined;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  const pictureOf = useMemberPictures();
  const onOpenLink = useOpenLink(workspaceId);
  const [newLines] = useState(newLineHolds);
  const [shownReplies] = useState(shownHolds);
  const [earlierOpened] = useState(() => new Set<string>());
  const settle = useFeedSettle(readerId);
  const swipesOf = useFeedSwipes(settle);
  const entries = useMemo(() => sections.flatMap((section) => section.entries), [sections]);
  const { inView, opened: read } = useFeedViewReads(entries);

  const opened = useCallback(
    (key: string) => {
      lowerKeyboard();
      read(key);
    },
    [read],
  );

  const remind = useMemo(
    () => ({ removeDue: laterRemoveDue(removeDue, later) }),
    [removeDue, later],
  );

  const [reminders, setReminders] = useState(heldReminders);
  const left = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (left.current) {
        left.current = false;
        setReminders(heldReminders());
      }

      return () => {
        left.current = true;
      };
    }, []),
  );

  const doors = useMemo<FeedDoors>(
    () => ({
      readerId,
      marks,
      pictureOf,
      onOpenItem,
      onOpenLink,
      inView,
      opened,
      remind,
      reminders,
      settle,
      newLines,
      shownReplies,
      earlierOpened,
    }),
    [
      readerId,
      marks,
      pictureOf,
      onOpenItem,
      onOpenLink,
      inView,
      opened,
      remind,
      reminders,
      settle,
      newLines,
      shownReplies,
      earlierOpened,
    ],
  );

  const card = useCallback(
    (entry: PhoneFeedEntry) => <FeedEntryCard entry={entry} doors={doors} />,
    [doors],
  );

  const asked = useNotificationAsked();

  return (
    <FeedList
      sections={sections}
      keyOf={entryKey}
      card={card}
      swipesOf={swipesOf}
      onRefresh={onRefresh}
      empty={empty}
      lead={<NotificationAskCard asked={asked} />}
      leadShown={asked !== undefined}
      catchUp={catchUp}
      failure={failure}
      onAtEnd={onAtEnd}
      scope={workspaceId}
      scopes={scopes}
      order={order}
      notice={notice}
      testId={INBOX_FEED_ID}
    />
  );
}
