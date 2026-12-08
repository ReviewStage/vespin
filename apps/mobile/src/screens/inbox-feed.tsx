import type { ManagerChatSending } from "@repo/features/agent-view";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { type HeldReminders, heldReminders } from "@repo/features/held-reminder-model";
import { ANSWER_IN_THREAD, askSummaryWords, INBOX_BOX_WORDS } from "@repo/features/inbox-ask-words";
import { INBOX_PREVIEW_TAIL, type InboxRow, inboxDigestThread } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import {
  FEED_ENTRY,
  FEED_NEED_WORDS,
  FEED_SETTLE,
  type FeedManagerThread,
  type FeedTaskThread,
  type FeedThreadPlace,
  feedEntryMark,
  feedEntryRead,
  feedEntryTitle,
  feedReminderMark,
  feedThreadPlace,
  INBOX_FEED_WORDS,
  itemMessageReminder,
  type MessageReminder,
  threadMessageReminder,
  threadReminderDue,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  holderTask,
  holderWorkspaceId,
  INBOX_READ_MARK,
  type InboxAnyHolder,
  type InboxDecideAsk,
  type InboxEventNames,
  type InboxThreadEventShown,
  type InboxThreadMessage,
  inboxActivity,
  inboxThreadMessages,
  isUnread,
  knownAsk,
  readersItem,
} from "@repo/features/inbox-list-model";
import { type InboxAsk, openAskOf, recommendedLabels } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_THREAD_LINE,
  type ChatAskResolve,
  chatAnswerShown,
  chatAskMessage,
  chatLineAnswer,
  chatLineSettled,
  chatResolveShown,
  chatThreadAsk,
  chatThreadLines,
  inboxNoteSaid,
  SETTLED_SAID,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, sendingChatAttachments } from "@repo/features/manager-chat-live";
import {
  type ManagerThreadMessage,
  type ManagerThreadView,
  threadClientKeys,
  withChatReplies,
} from "@repo/features/manager-threads-live";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  type NewLine,
  type NewLineHolds,
  newLineHolds,
  newLineOf,
  splittingReadThrough,
} from "@repo/features/new-line-model";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { type ShownHolds, shownHolds } from "@repo/features/shown-replies-model";
import { ACT_KIND } from "@repo/host/acts";
import { selectManagerChat, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ASK_GLYPH,
  type ChatCardPicture,
  chatCardPictures,
  FEED_FOOT,
  FEED_REPLIES_SHOWN,
  FeedAskFoot,
  FeedCard,
  type FeedCardStanding,
  FeedList,
  type FeedListSection,
  FeedNotice,
  type FeedPlaceMark,
  type FeedReadFailure,
  FeedReplyPress,
  type FeedSwipes,
  feedCardBody,
  feedFootOf,
  GLYPH,
  type MarkdownWordPicture,
  type MessageReminded,
  ROW_ACTION_TONE,
  type RowAction,
  THREAD_MEDIA,
  type ThreadDrawing,
  type ThreadEvent,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useThreadBoxClaimed } from "../agents/thread-box-claims.js";
import { useShownAgent } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { messagesMedia, useOpenOptionPage, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { useFeedViewReads } from "../inbox/use-feed-view-reads.js";
import {
  useInboxActs,
  useInboxThread,
  useThreadMedia,
  useThreadsMedia,
} from "../inbox/use-inbox.js";
import type { PhoneFeedEntry } from "../inbox/use-inbox-feed.js";
import { pendingThreadFile, useThreadAnswer, useThreadDraft } from "../inbox/use-thread-answer.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { NotificationAskCard, useNotificationAsked } from "../notification-ask.js";
import { useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow, useTaskRow } from "../tasks/task-windows.js";
import { useLinkStandings } from "../tasks/use-link-standings.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import {
  heldChatAsk,
  openAskMedia,
  REPLY_WORDS,
  type RowFiles,
  type RowMessageLinks,
  rowItem,
  rowMessageParts,
} from "./inbox-ask.js";
import { InboxItemBox } from "./inbox-item-box.js";
import type { RemindMenu, useRemind } from "./inbox-remind.js";
import { ChatThreadBox } from "./manager-thread-screens.js";

const MANAGER_THREAD_ROUTE = "/agents/[id]/thread/[root]";

const UNNAMED_MANAGER = "Manager";

const UNLISTED_AGENT = "Agent";

const MARK_REFUSED = "The thread wasn't marked.";

const DONE_REFUSED = "The thread wasn't marked done.";

type FeedAsking = FeedManagerThread<InboxAnyHolder, InboxRow>["asks"][number];

function FeedDecideFoot({
  decide,
  asking,
  readerId,
  onOpenThread,
}: {
  readonly decide: InboxDecideAsk;
  readonly asking: FeedAsking;
  readonly readerId: string | undefined;
  readonly onOpenThread: () => void;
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

  const answer = useThreadAnswer(listed, readerId);
  const { draft } = useThreadDraft(answer);
  const recommended = recommendedLabels(decide);
  const picked = decide.options.find(({ label }) => draft.choices.includes(label))?.label;

  const options = decide.options.map((option) => ({
    label: option.label,
    recommended: recommended.includes(option.label),
    picked: option.label === picked,
    onPress: () =>
      answer.onDraft((now) => ({
        ...now,
        choices: now.choices.includes(option.label) ? [] : [option.label],
      })),
  }));

  return (
    <FeedAskFoot
      words={askSummaryWords(decide)}
      glyph={ASK_GLYPH[decide.type]}
      act={ANSWER_IN_THREAD}
      options={options}
      send={
        picked === undefined
          ? undefined
          : {
              label: INBOX_BOX_WORDS.SEND,
              onPress: () => {
                if (answer.sendAnswer({ ...EMPTY_INBOX_DRAFT, choices: [picked] }))
                  answer.onDraft((now) => ({ ...now, choices: [] }));
              },
            }
      }
      note={answer.note}
      onOpen={onOpenThread}
    />
  );
}

function FeedFootSlot({
  onScreen,
  asking,
  readerId,
  elsewhere = false,
  onOpenThread,
  box,
}: {
  readonly onScreen: boolean;
  readonly asking: FeedAsking | undefined;
  readonly readerId: string | undefined;
  readonly elsewhere?: boolean | undefined;
  readonly onOpenThread: () => void;
  readonly box: (press: ReactNode) => ReactNode;
}) {
  const ask = asking === undefined ? undefined : rowAsk(asking.item, readerId);

  if (asking !== undefined && ask !== undefined) {
    const { decide } = inboxActivity(asking.item, readerId);

    return decide === undefined ? (
      <FeedAskFoot
        words={askSummaryWords(ask)}
        glyph={ASK_GLYPH[ask.type]}
        act={ANSWER_IN_THREAD}
        options={[]}
        note={undefined}
        onOpen={onOpenThread}
      />
    ) : (
      <FeedDecideFoot
        key={asking.item.id}
        decide={decide}
        asking={asking}
        readerId={readerId}
        onOpenThread={onOpenThread}
      />
    );
  }

  const press = <FeedReplyPress words={REPLY_WORDS} onPress={onOpenThread} />;

  return feedFootOf({ onScreen, elsewhere }) === FEED_FOOT.BOX ? box(press) : press;
}

function TaskCardBox({
  itemId,
  agentName,
  press,
}: {
  readonly itemId: string;
  readonly agentName: string;
  readonly press: ReactNode;
}) {
  const { listed, readerId } = useInboxThread(itemId);

  if (listed === undefined) return press;

  return <InboxItemBox listed={listed} readerId={readerId} agentName={agentName} inCard />;
}

function rowAsk(item: InboxRow, readerId: string | undefined): InboxAsk | undefined {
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

function ownMessage(message: ThreadMessage, readerId: string | undefined): boolean {
  return !message.writer.agent && message.writer.id !== undefined && message.writer.id === readerId;
}

interface FeedDoors {
  readonly readerId: string | undefined;
  readonly pictureOf: PictureOf;
  readonly onOpenItem: (id: string) => void;
  readonly drawing: ThreadDrawing;
  readonly writerOpen: ReturnType<typeof useWriterOpen>;
  readonly inView: (key: string) => (inView: boolean) => void;
  readonly opened: (key: string) => void;
  readonly remind: Pick<ReturnType<typeof useRemind>, "messageMenu" | "removeDue">;
  readonly newLines: NewLineHolds;
  readonly shownReplies: ShownHolds;
  readonly shownLines: ShownHolds;
  readonly reminders: HeldReminders;
  readonly settle: FeedSettleAction;
}

type FeedSettleAction = (entry: PhoneFeedEntry) => RowAction | undefined;

function feedStanding(entry: PhoneFeedEntry, doors: FeedDoors): FeedCardStanding | undefined {
  const mark = feedEntryMark(entry, doors.readerId, Date.now());

  if (mark === undefined) return undefined;
  const { status, label, settled } = mark;

  return { status, label, settled, onPress: doors.settle(entry)?.onPress };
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

function messageMenu(
  onPress: () => void,
  remind: RemindMenu | undefined,
  removeDue: RowAction | undefined,
): ThreadMessage["menu"] {
  const markUnread = {
    label: INBOX_READ_MARK.UNREAD,
    symbol: GLYPH.MARK_UNREAD,
    tone: ROW_ACTION_TONE.READ,
    onPress,
  };

  return [
    [
      markUnread,
      ...(removeDue === undefined ? [] : [removeDue]),
      ...(remind === undefined ? [] : [remind]),
    ],
  ];
}

interface MessageReminderOn {
  readonly holds: boolean;
  readonly reminded: MessageReminded | undefined;
}

function reminderOn(
  standing: MessageReminder | undefined,
  messageId: string,
  onRemove?: (() => void) | undefined,
  held?: MessageReminder | undefined,
): MessageReminderOn {
  const holds = standing?.messageId === messageId;

  const reminded =
    holds && standing?.due === true
      ? { at: standing.at, onRemove }
      : held?.messageId === messageId
        ? { at: held.at, onRemove: undefined }
        : undefined;

  return { holds, reminded };
}

function itemCardMessages(
  item: InboxRow,
  thread: readonly InboxThreadMessage[],
  agent: { readonly name: string; readonly harness: ModelProvider | undefined },
  doors: FeedDoors,
  actions: {
    readonly markUnread: (message: InboxThreadMessage) => void;
    readonly reminds: boolean;
    readonly removeDue?: RowAction | undefined;
    readonly links: RowMessageLinks;
    readonly files: RowFiles;
    readonly dueAt?: number | undefined;
  },
): readonly ThreadMessage[] {
  const { pictureOf, writerOpen, remind } = doors;

  const standing = itemMessageReminder(item, Date.now(), actions.dueAt);

  const held = doors.reminders.held(
    item.id,
    true,
    standing,
    item.remindAt !== undefined || actions.dueAt !== undefined,
  );

  const removeOwn = lettingGo(
    doors.reminders,
    item.id,
    remind.removeDue({ itemIds: [item.id] }),
  )?.onPress;

  return rowMessageParts(item, thread, actions.links, actions.files).map(
    ({ message, parts }): ThreadMessage => {
      const on = reminderOn(standing, message.id, removeOwn, held);

      return {
        id: message.id,
        at: message.at,
        ...parts,
        writer: {
          ...message.writer,
          id: message.writer.agent ? undefined : message.writer.userId,
          picture: message.writer.agent ? undefined : pictureOf(message.writer.userId),
          harness: message.writer.agent ? agent.harness : undefined,
          onOpen: writerOpen(item.agentId, message.writer),
        },
        menu: messageMenu(
          () => actions.markUnread(message),
          actions.reminds
            ? remind.messageMenu({
                item,
                messageId: message.id,
                holds: on.holds,
                removedElsewhere: actions.removeDue !== undefined,
              })
            : undefined,
          actions.removeDue,
        ),
        reminded: on.reminded,
      };
    },
  );
}

function eventWithFace(
  event: InboxThreadEventShown,
  pictureOf: (userId: string) => string | undefined,
): ThreadEvent {
  return {
    ...event,
    who: {
      ...event.who,
      picture: event.who.id === undefined ? undefined : pictureOf(event.who.id),
    },
  };
}

function withResolveLines<Message extends ThreadMessage>(
  messages: readonly Message[],
  resolves: readonly ChatAskResolve[],
  names: InboxEventNames,
  pictureOf: (userId: string) => string | undefined,
): readonly Message[] {
  if (resolves.length === 0) return messages;

  return messages.map((message, index) => {
    const after = resolves.flatMap((resolve) =>
      messages.findLastIndex((each) => each.at <= resolve.at) === index
        ? [eventWithFace(chatResolveShown(resolve, names), pictureOf)]
        : [],
    );

    return after.length === 0
      ? message
      : { ...message, after: [...(message.after ?? []), ...after] };
  });
}

function useCardDrawing(
  drawing: ThreadDrawing,
  words: readonly string[],
  place: FeedThreadPlace | undefined,
): ThreadDrawing {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;
  const workspace = workspaces?.find((each) => each.id === place?.workspaceId);
  const repository = place?.repository ?? null;
  const linkStanding = useLinkStandings(words, repository, workspace);

  return useMemo(
    () => ({ ...drawing, repository, linkStanding }),
    [drawing, repository, linkStanding],
  );
}

interface LineMarking {
  accepted: { readonly line: NewLine; readonly pick: number };
  shown: number;
  picks: number;
}

function markLineFrom(
  card: {
    readonly markings: Map<string, LineMarking>;
    readonly newLines: NewLineHolds;
    readonly key: string;
  },
  line: NewLine,
  send: (kept: () => void) => Promise<boolean>,
): void {
  const { markings, newLines, key } = card;

  const standing = markings.get(key) ?? {
    accepted: { line: newLines.line(key, false, null), pick: 0 },
    shown: 0,
    picks: 0,
  };

  markings.set(key, standing);
  standing.picks += 1;
  const pick = standing.picks;
  standing.shown = pick;
  newLines.move(key, line);
  console.warn(`[new-line] pick ${pick} moved ${key} to ${line?.id ?? "none"}`);

  const kept = () => {
    if (pick > standing.accepted.pick) standing.accepted = { line, pick };

    if (standing.shown > pick) return;
    standing.shown = pick;
    newLines.move(key, line);
  };

  void send(kept).then((went) => {
    console.warn(`[new-line] pick ${pick} went=${String(went)} shown=${standing.shown}`);

    if (went || standing.shown !== pick) return;
    standing.shown = standing.accepted.pick;
    newLines.move(key, standing.accepted.line);
  });
}

function TaskThreadCard({
  entry,
  doors,
}: {
  readonly entry: FeedTaskThread<InboxAnyHolder, InboxRow>;
  readonly doors: FeedDoors;
}) {
  const { holder, item } = entry;
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const inboxActs = useInboxActs();
  const agent = useShownAgent(item.agentId);
  const agentName = agent === undefined ? UNLISTED_AGENT : agentNameOf(agent);
  const harness = agent === undefined ? undefined : providerOf(agent.model);
  const { readerId } = doors;
  const task = holderTask(holder);

  const thread = useMemo(
    () => inboxThreadMessages({ ...item, thread: item.digest.tail }, agentName, readerId),
    [item, agentName, readerId],
  );

  const whole = item.digest.tail.length < INBOX_PREVIEW_TAIL;
  const [rootMessage, ...threadReplies] = thread;

  const keptReplies = doors.shownReplies.shown(entry.key, true, whole ? threadReplies : thread, {
    count: FEED_REPLIES_SHOWN,
    partial: !whole,
  });

  const drawnMessages = useMemo(
    () => (whole && rootMessage !== undefined ? [rootMessage, ...keptReplies] : keptReplies),
    [whole, rootMessage, keptReplies],
  );

  const media = useMemo(() => {
    const tailIds = new Set(thread.map((message) => message.id));

    return messagesMedia([
      ...thread,
      ...drawnMessages.filter((message) => !tailIds.has(message.id)),
    ]);
  }, [thread, drawnMessages]);

  const { tail } = item.digest;

  const pending = useCallback(
    (itemId: string, attachmentId: string) => pendingThreadFile(itemId, attachmentId, tail),
    [tail],
  );

  const files = useThreadMedia(item.id, media, pending);

  const markings = useRef(new Map<string, LineMarking>());

  const { onOpenItem, opened } = doors;

  const open = useCallback(() => {
    opened(entry.key);
    onOpenItem(item.id);
  }, [opened, onOpenItem, entry.key, item.id]);

  const openThreadOnWeb = useOpenThreadOnWeb(holderWorkspaceId(holder));
  const repository = holderRepository(holder);
  const { onOpenLink } = doors.drawing;

  const removeDue = useMemo(
    () =>
      entry.due
        ? lettingGo(doors.reminders, item.id, doors.remind.removeDue({ itemIds: [item.id] }))
        : undefined,
    [entry.due, doors.remind, item],
  );

  const memberOf = useMemberFaces(holderWorkspaceId(holder));

  const noteSaid = useMemo(() => inboxNoteSaid({ ...item, thread: item.digest.tail }), [item]);

  const messages = useMemo(
    () =>
      withResolveLines(
        itemCardMessages(item, drawnMessages, { name: agentName, harness }, doors, {
          markUnread: (message) =>
            markLineFrom(
              { markings: markings.current, newLines: doors.newLines, key: entry.key },
              whole && message.id === rootMessage?.id ? null : { id: message.id, at: message.at },
              (kept) =>
                inboxActs.markUnreadFrom(item, { messageId: message.id, sentAt: message.at }, kept),
            ),
          reminds: true,
          dueAt: entry.dueAt,
          removeDue,
          links: { repository, openLink: onOpenLink },
          files: {
            files,
            openElsewhere: () => openThreadOnWeb({ taskId: task?.id, itemId: item.id }),
          },
        }).map((message) => ({ ...message, settles: noteSaid.get(message.id) })),
        chatThreadAsk(item, item.digest.tail).resolves.filter(
          (resolve) => resolve.note === undefined,
        ),
        { agentName, readerId, memberName: (userId) => memberOf(userId)?.name },
        (userId) => memberOf(userId)?.picture,
      ),
    [
      memberOf,
      noteSaid,
      readerId,
      item,
      entry.dueAt,
      drawnMessages,
      agentName,
      harness,
      doors,
      inboxActs,
      repository,
      onOpenLink,
      files,
      openThreadOnWeb,
      task?.id,
      removeDue,
      entry.key,
      whole,
      rootMessage,
    ],
  );

  const words = useMemo(() => messages.map((message) => message.words), [messages]);
  const drawing = useCardDrawing(doors.drawing, words, feedThreadPlace(entry, undefined));

  const weighed = messages.map((message) => ({ ...message, own: ownMessage(message, readerId) }));
  const [first, ...rest] = weighed;

  const drawnThread = {
    root: whole ? first : undefined,
    replies: whole ? rest : weighed,
    replyCount: whole ? threadReplies.length : undefined,
    unread: isUnread(item),
  };

  const tailWeighed = thread.map((message) => ({
    id: message.id,
    at: message.at,
    own:
      !message.writer.agent &&
      message.writer.userId !== undefined &&
      message.writer.userId === readerId,
  }));

  const [tailFirst, ...tailRest] = tailWeighed;

  const tailThread = {
    root: whole ? tailFirst : undefined,
    replies: whole ? tailRest : tailWeighed,
    replyCount: whole ? tailRest.length : undefined,
    unread: isUnread(item),
    readThrough: splittingReadThrough(tailWeighed, item.readThrough),
  };

  const heldLine = doors.newLines.line(entry.key, true, newLineOf(tailThread), {
    readThrough: item.readThrough,
    markedUnread: item.markedUnread === true,
  });

  useEffect(() => {
    console.warn(
      `[new-line] card ${item.id} line=${heldLine?.id ?? "none"} unread=${String(isUnread(item))} marked=${String(item.markedUnread === true)} readThrough=${String(item.readThrough)} shown=${drawnThread.replies.length}`,
    );
  }, [heldLine?.id, item, drawnThread.replies.length]);

  const body = feedCardBody(drawnThread, heldLine, drawnThread.replies);

  const openPlace = () =>
    router.push(
      onOwnTab(
        task === undefined
          ? iosAgentRoute(item.agentId)
          : iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id }),
      ),
    );

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <FeedCard
        place={holderName(holder)}
        title={feedEntryTitle(entry)}
        standing={feedStanding(entry, doors)}
        mark={holderMark(holder)}
        onOpenPlace={openPlace}
        unread={entry.unread}
        need={entry.need === undefined ? undefined : FEED_NEED_WORDS[entry.need]}
        reminder={feedReminderMark(entry, removeDue?.onPress)}
        onInView={doors.inView(entry.key)}
        thread={body}
        onOpenThread={open}
        foot={(onScreen) => (
          <FeedFootSlot
            onScreen={onScreen}
            asking={entry}
            readerId={readerId}
            onOpenThread={open}
            box={(press) => (
              <TaskCardBox key={item.id} itemId={item.id} agentName={agentName} press={press} />
            )}
          />
        )}
        drawing={drawing}
      />
    </PicturesProvider>
  );
}

function chatPictures(
  placed: ReturnType<typeof chatCardPictures> | undefined,
  refOf: ReturnType<typeof usePictures>["refOf"],
  retry: ReturnType<typeof usePictures>["retry"],
): Pick<ThreadMessage, "media" | "wordPictures" | "wordPicture"> & { readonly words?: string } {
  const wordPictures = placed?.wordPictures;

  const wordPicture = (name: string): MarkdownWordPicture | undefined => {
    const picture = wordPictures?.get(name);

    if (picture === undefined) return undefined;
    const { source, onRetry } = chatPictureMedia(picture, refOf, retry);

    return { source, onRetry };
  };

  return {
    ...(placed === undefined ? undefined : { words: placed.words }),
    media: (placed?.pictures ?? []).map((picture) => chatPictureMedia(picture, refOf, retry)),
    wordPictures,
    wordPicture,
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

function chatMessage(
  message: ManagerThreadMessage,
  manager: { readonly name: string; readonly face: ManagerThreadView["managerFace"] },
  pictureOf: PictureOf,
  writerOpen: FeedDoors["writerOpen"],
  pictures: ReturnType<typeof chatPictures>,
  menu: ThreadMessage["menu"],
): ThreadMessage {
  const agent = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const userId = message.authorUserId ?? undefined;
  const onOpen = writerOpen(message.agentId, { agent, userId });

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
    words: message.text,
    typed: !agent,
    ...pictures,
    edited: message.editedAt !== null,
    menu,
  };
}

function ManagerThreadCard({
  entry,
  doors,
}: {
  readonly entry: FeedManagerThread<InboxAnyHolder, InboxRow>;
  readonly doors: FeedDoors;
}) {
  const { asks } = entry;
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const acts = useHostActs();
  const write = useWrite();
  const inboxActs = useInboxActs();
  const markings = useRef(new Map<string, LineMarking>());
  const { readerId, pictureOf, writerOpen } = doors;
  const { agentId, rootId } = entry.thread;
  const manager = useAgentRow(agentId);
  const memberOf = useMemberFaces(manager?.workspaceId);
  const chatSelect = useMemo(() => selectManagerChat(agentId), [agentId]);
  const chat = useQuery({ ...appStateQuery, select: chatSelect }).data?.rows;

  const read = useMemo(
    () => withChatReplies(entry.thread, chat?.messages, readerId),
    [entry.thread, chat?.messages, readerId],
  );

  const heldReplies = doors.shownReplies.shown(entry.key, true, read.replies, {
    count: FEED_REPLIES_SHOWN,
    partial: true,
  });

  const thread = useMemo(() => {
    const newest = new Map(
      [...read.askedEarlier, ...read.replies].map((reply) => [reply.id, reply]),
    );

    const shown = heldReplies.map((reply) => newest.get(reply.id) ?? reply);
    const shownIds = new Set(shown.map((reply) => reply.id));

    return {
      ...read,
      replies: shown,
      askedEarlier: read.askedEarlier.filter((reply) => !shownIds.has(reply.id)),
    };
  }, [read, heldReplies]);

  const going = useMemo(() => {
    const landed = threadClientKeys(thread);

    return (chat?.sending ?? []).filter(
      (sent) => goingIn(sent, rootId) && !landed.has(sent.clientKey),
    );
  }, [chat?.sending, rootId, thread]);

  const name = thread.managerTitle ?? UNNAMED_MANAGER;

  const words = useMemo(
    () => [thread.root, ...thread.replies].map((message) => message.text),
    [thread],
  );

  const pictured = useMemo(
    () =>
      new Map(
        [thread.root, ...thread.replies].map((message) => [message.id, chatCardPictures(message)]),
      ),
    [thread],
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

  const place = feedThreadPlace(entry, manager);
  const drawing = useCardDrawing(doors.drawing, words, place);
  const openThreadOnWeb = useOpenThreadOnWeb(place?.workspaceId);

  const askThreads = useMemo(
    () =>
      asks.map(({ item }) => {
        const read = inboxThreadMessages({ ...item, thread: item.digest.tail }, name, readerId);

        return {
          item,
          thread: read,
          itemId: item.id,
          media: [...messagesMedia(read), ...openAskMedia(rowItem(item))],
        };
      }),
    [asks, name, readerId],
  );

  const pending = useCallback(
    (itemId: string, attachmentId: string) =>
      pendingThreadFile(
        itemId,
        attachmentId,
        asks.find(({ item }) => item.id === itemId)?.item.digest.tail,
      ),
    [asks],
  );

  const filesOf = useThreadsMedia(askThreads, pending);
  const openPage = useOpenOptionPage(place?.workspaceId, doors.drawing.onOpenLink);

  const askFiles = (itemId: string): RowFiles => ({
    files: filesOf(itemId),
    openElsewhere: () => openThreadOnWeb({ taskId: undefined, itemId }),
    scope: (drawn) => (
      <PicturesProvider
        owner={PICTURE_OWNER.INBOX}
        ownerId={itemId}
        kind={PRODUCT_PICTURE_KIND.INBOX}
      >
        {drawn}
      </PicturesProvider>
    ),
  });

  const mark = (
    readMark: typeof READ_MARK.READ | typeof READ_MARK.UNREAD,
    from?: ManagerThreadMessage,
  ) =>
    void write(
      () =>
        acts[ACT_KIND.AGENTS_MARK_READ]({
          agentId,
          readMark,
          thread: rootId,
          ...(from === undefined
            ? undefined
            : { unreadFrom: { messageId: from.id, sentAt: from.createdAt } }),
        }),
      {
        refused: (answer) => ("failure" in answer ? MARK_REFUSED : undefined),
        retry: true,
        subject: { kind: WRITE_SUBJECT.THREAD_READ, id: rootId },
      },
    );

  const lines = chatThreadLines(
    [thread.root, ...thread.replies],
    asks.map(({ item }) => chatThreadAsk(item, item.digest.tail)),
  );

  const askLinks = { repository: drawing.repository ?? null, openLink: doors.drawing.onOpenLink };

  const reminder = {
    agentId,
    rootId,
    remindAt: entry.remindAt,
    asks: asks.map(({ item }) => item),
  };

  const threadDue = threadReminderDue(thread, Date.now());

  const removeDue = entry.due
    ? lettingGo(
        doors.reminders,
        entry.key,
        doors.remind.removeDue({
          itemIds: dueItemIds(entry),
          thread: threadDue ? reminder : undefined,
        }),
      )
    : undefined;

  const removeThread = lettingGo(
    doors.reminders,
    entry.key,
    doors.remind.removeDue({ itemIds: [], thread: reminder }),
  )?.onPress;

  const inboxMessages = new Map(
    askThreads.flatMap(({ item, thread: read }) =>
      itemCardMessages(item, read, { name, harness: undefined }, doors, {
        markUnread: (message) =>
          markLineFrom(
            { markings: markings.current, newLines: doors.newLines, key: entry.key },
            { id: message.id, at: message.at },
            (kept) =>
              inboxActs.markUnreadFrom(item, { messageId: message.id, sentAt: message.at }, kept),
          ),
        reminds: false,
        removeDue,
        links: askLinks,
        files: askFiles(item.id),
      }).map((message) => [message.id, message] as const),
    ),
  );

  const now = Date.now();
  const standing = threadMessageReminder(thread, now);

  const heldMark = doors.reminders.held(
    entry.key,
    true,
    standing,
    thread.remindAt !== null && thread.remindAt > now,
  );

  const askOn = new Map(
    asks.flatMap(({ item }) => {
      const messageId = chatAskMessage(item);

      return messageId === undefined ? [] : [[messageId, item] as const];
    }),
  );

  const laidMessages = lines.flatMap((line) => {
    const drawn =
      line.kind === CHAT_THREAD_LINE.CHAT
        ? chatMessage(
            line.message,
            { name, face: thread.managerFace },
            pictureOf,
            writerOpen,
            chatPictures(pictured.get(line.message.id), refOf, retry),
            messageMenu(
              () => mark(READ_MARK.UNREAD, line.message),
              doors.remind.messageMenu({
                thread: reminder,
                messageId: line.message.id,
                holds: reminderOn(standing, line.message.id).holds,
                removedElsewhere: removeDue !== undefined && threadDue,
              }),
              removeDue,
            ),
          )
        : line.kind === CHAT_THREAD_LINE.RESOLVED
          ? line.resolve.note === undefined
            ? undefined
            : inboxMessages.get(line.resolve.note.id)
          : inboxMessages.get(line.message.id);

    const held =
      line.kind === CHAT_THREAD_LINE.CHAT
        ? heldChatAsk(askOn.get(line.message.id), readerId, askLinks, (itemId) => ({
            files: askFiles(itemId),
            openPage,
          }))
        : undefined;

    const reminded =
      line.kind === CHAT_THREAD_LINE.CHAT
        ? reminderOn(standing, line.message.id, removeThread, heldMark).reminded
        : drawn?.reminded;

    const answer =
      line.kind === CHAT_THREAD_LINE.CHAT
        ? chatAnswerShown({ ...chatLineAnswer(line), message: line.message })
        : undefined;

    const settles =
      line.kind === CHAT_THREAD_LINE.CHAT
        ? chatLineSettled(line)
        : line.kind === CHAT_THREAD_LINE.RESOLVED
          ? SETTLED_SAID.RESOLVED
          : undefined;

    return drawn === undefined
      ? []
      : [
          {
            ...drawn,
            ...answer,
            settles,
            held: held ?? drawn.held,
            own: ownMessage(drawn, readerId),
            reminded,
          },
        ];
  });

  const messages = withResolveLines(
    laidMessages,
    lines.flatMap((line) =>
      line.kind === CHAT_THREAD_LINE.RESOLVED && line.resolve.note === undefined
        ? [line.resolve]
        : [],
    ),
    { agentName: name, readerId, memberName: (userId) => memberOf(userId)?.name },
    (userId) => memberOf(userId)?.picture,
  );

  const sending = going.map((sent) => {
    const message = sendingMessage(sent, agentId, readerId, memberOf);

    const drawn = chatMessage(
      message,
      { name, face: thread.managerFace },
      pictureOf,
      writerOpen,
      chatPictures(chatCardPictures(message), refOf, retry),
      undefined,
    );

    return { ...drawn, own: ownMessage(drawn, readerId) };
  });

  const root = messages.find((message) => message.id === thread.root.id);
  const replies = [...messages.filter((message) => message !== root), ...sending];

  const rows = lines.filter(
    (line) => line.kind !== CHAT_THREAD_LINE.RESOLVED || line.resolve.note !== undefined,
  );

  const laidIn = rows.length - 1 - thread.replies.length + sending.length;

  const weighed = {
    root,
    replies,
    replyCount: thread.replyCount + laidIn,
    unread: thread.unread,
    readThrough: thread.readThrough,
  };

  const lineReplies = messages.filter((message) => message !== root);

  const shownLines = doors.shownLines.shown(entry.key, true, lineReplies, {
    count: FEED_REPLIES_SHOWN,
    partial: false,
  });

  const body = feedCardBody(weighed, doors.newLines.line(entry.key, true, newLineOf(weighed)), [
    ...shownLines,
    ...sending,
  ]);

  const open = () => {
    doors.opened(entry.key);
    router.push({
      pathname: onOwnTab(MANAGER_THREAD_ROUTE),
      params: { id: agentId, root: rootId },
    });
  };

  const asking = asks.findLast(({ item }) => rowAsk(item, readerId) !== undefined);
  const elsewhere = useThreadBoxClaimed(agentId, rootId);

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.AGENT}
      ownerId={agentId}
      kind={PRODUCT_PICTURE_KIND.AGENT}
    >
      <FeedCard
        place={name}
        title={feedEntryTitle(entry)}
        standing={feedStanding(entry, doors)}
        mark={{ face: thread.managerFace ?? undefined }}
        onOpenPlace={() => router.push(onOwnTab(iosAgentRoute(agentId)))}
        unread={entry.unread}
        need={entry.need === undefined ? undefined : FEED_NEED_WORDS[entry.need]}
        reminder={feedReminderMark(entry, removeDue?.onPress)}
        onInView={doors.inView(entry.key)}
        thread={body}
        onOpenThread={open}
        foot={(onScreen) => (
          <FeedFootSlot
            onScreen={onScreen}
            asking={asking}
            readerId={readerId}
            elsewhere={elsewhere}
            onOpenThread={open}
            box={() => (
              <ChatThreadBox
                key={rootId}
                agentId={agentId}
                root={rootId}
                slack={thread.root.slackMirrored === true}
              />
            )}
          />
        )}
        drawing={drawing}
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
  const name = agentNameOf(agent);
  const openAgent = () => router.push(onOwnTab(iosAgentRoute(agent.id)));

  return (
    <FeedNotice
      place={task?.name ?? name}
      mark={
        task === undefined
          ? { face: agent.face ?? undefined, harness: providerOf(agent.model) }
          : { status: task.status }
      }
      onOpenPlace={() =>
        task === undefined
          ? openAgent()
          : router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id })))
      }
      words={INBOX_FEED_WORDS.AGENT_FAILED}
      at={entry.failedAt}
      now={doors.drawing.now}
      onOpen={openAgent}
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
        onPress: () =>
          items.length === 1 && only !== undefined ? acts.resolve(only) : acts.resolveMany(items),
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

function FeedEntryCard({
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
}

export function InboxFeedList({
  sections,
  readerId,
  workspaceId,
  onOpenItem,
  onRefresh,
  empty,
  messageMenu,
  removeDue,
  failure,
  onAtEnd,
}: {
  readonly sections: readonly FeedListSection<PhoneFeedEntry>[];
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onOpenItem: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly empty: ReactNode | undefined;
  readonly messageMenu: ReturnType<typeof useRemind>["messageMenu"];
  readonly removeDue: ReturnType<typeof useRemind>["removeDue"];
  readonly failure: FeedReadFailure | undefined;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  const pictureOf = useMemberPictures();
  const writerOpen = useWriterOpen();
  const settle = useFeedSettle(readerId);
  const swipesOf = useFeedSwipes(settle);
  const openLink = useOpenLink(workspaceId);
  const drawing = useMemo(() => ({ onOpenLink: openLink }), [openLink]);
  const entries = useMemo(() => sections.flatMap((section) => section.entries), [sections]);
  const { inView, opened } = useFeedViewReads(entries);
  const remind = useMemo(() => ({ messageMenu, removeDue }), [messageMenu, removeDue]);
  const [heldLines, setHeldLines] = useState(newLineHolds);
  const linesNow = useRef(heldLines);
  const [reminders, setReminders] = useState(heldReminders);
  const [shownReplies, setShownReplies] = useState(shownHolds);
  const [shownLines, setShownLines] = useState(shownHolds);

  const newLines: NewLineHolds = useMemo(
    () => ({
      line: (key, ready, fresh, mark) => linesNow.current.line(key, ready, fresh, mark),
      move: (key, line) => {
        linesNow.current.move(key, line);
        setHeldLines((now) => ({ ...now }));
      },
    }),
    [heldLines],
  );

  useEffect(() => {
    console.warn("[new-line] feed list mounted");

    return () => console.warn("[new-line] feed list unmounted");
  }, []);

  useFocusEffect(
    useCallback(() => {
      console.warn("[new-line] feed holds reset on focus");
      const fresh = newLineHolds();
      linesNow.current = fresh;
      setHeldLines(fresh);
      setReminders(heldReminders());
      setShownReplies(shownHolds());
      setShownLines(shownHolds());
    }, []),
  );

  const card = useCallback(
    (entry: PhoneFeedEntry) => (
      <FeedEntryCard
        entry={entry}
        doors={{
          readerId,
          pictureOf,
          onOpenItem,
          drawing,
          writerOpen,
          inView,
          opened,
          remind,
          newLines,
          reminders,
          shownReplies,
          shownLines,
          settle,
        }}
      />
    ),
    [
      readerId,
      pictureOf,
      onOpenItem,
      drawing,
      writerOpen,
      inView,
      opened,
      remind,
      newLines,
      reminders,
      shownReplies,
      shownLines,
      settle,
    ],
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
      failure={failure}
      onAtEnd={onAtEnd}
      scope={workspaceId}
    />
  );
}
