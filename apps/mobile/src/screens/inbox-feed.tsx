// inbox-feed.tsx -- the Inbox as one feed, as the panel draws it: a card for each thread the reader is in, task agents' Inbox threads and Manager chat threads alike, and one for each agent they started that failed, newest activity first, in an order that holds while the screen stands.

import type { ManagerChatSending } from "@repo/features/agent-view";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { type HeldReminders, heldReminders } from "@repo/features/held-reminder-model";
import { askHeadWords, INBOX_BOX_WORDS, RESOLVE } from "@repo/features/inbox-ask-words";
import { INBOX_PREVIEW_TAIL, type InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  FEED_NEED_WORDS,
  type FeedManagerThread,
  type FeedTaskThread,
  type FeedThreadPlace,
  feedEntryRead,
  feedReminderMark,
  feedThreadPlace,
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
  type InboxEventNames,
  type InboxThreadMessage,
  inboxThreadMessages,
  isUnread,
  knownAsk,
  readersItem,
} from "@repo/features/inbox-list-model";
import { INBOX_ASK, INBOX_STATUS, type InboxAsk, openAskOf } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  CHAT_THREAD_LINE,
  type ChatAskResolve,
  chatAskMessage,
  chatAskOf,
  chatResolveShown,
  chatThreadAsk,
  chatThreadLines,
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
import { type NewLineHolds, newLineHolds, newLineOf } from "@repo/features/new-line-model";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { type ShownHolds, shownHolds } from "@repo/features/shown-replies-model";
import { ACT_KIND } from "@repo/host/acts";
import { selectManagerChat, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  type ChatCardPicture,
  chatCardPictures,
  FEED_FOOT,
  FEED_REPLIES_SHOWN,
  FeedCard,
  FeedList,
  FeedNotice,
  type FeedPlaceMark,
  FeedReplyPress,
  type FeedSwipes,
  feedCardBody,
  feedFootOf,
  GLYPH,
  type Glyph,
  type ListScopes,
  type MarkdownWordPicture,
  type MessageReminded,
  ROW_ACTION_TONE,
  type RowAction,
  THREAD_MEDIA,
  type ThreadDrawing,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { THREAD_BOX, useThreadBoxCarry } from "../agents/thread-box-carry.js";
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
import { pendingThreadFile } from "../inbox/use-thread-answer.js";
import { useWriterOpen } from "../inbox/writer-open.js";
import { type PictureOf, useMemberFaces, useMemberPictures } from "../member-pictures.js";
import { useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow, useTaskRow } from "../tasks/task-windows.js";
import { useLinkStandings } from "../tasks/use-link-standings.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import {
  heldChatAsk,
  openAskMedia,
  type RowFiles,
  type RowMessageLinks,
  rowItem,
  rowMessageParts,
} from "./inbox-ask.js";
import { InboxItemBox } from "./inbox-item-box.js";
import type { RemindMenu, useRemind } from "./inbox-remind.js";
import { ChatThreadBox } from "./manager-thread-screens.js";

/** A Manager chat thread's route, on any tab's stack, by the Manager's id and the thread's root. */
const MANAGER_THREAD_ROUTE = "/tasks/agent/[id]/thread/[root]";

/** What a Manager is called where the threads read names none. */
const UNNAMED_MANAGER = "Manager";

/** What an agent is called where the task list does not hold it. */
const UNLISTED_AGENT = "Agent";

/** What a card's reply press says while no ask waits on the reader, as the box it opens asks. */
const REPLY_WORDS = `${INBOX_BOX_WORDS.REPLY_PLACEHOLDER}…`;

/** What a card says of an agent the reader started that failed, after its name. */
const FAILED_WORDS = "failed";

/** What a mark that did not go says. */
const MARK_REFUSED = "The thread wasn't marked.";

/** Each ask's glyph on a card's reply press, as its row's line wears it. */
const ASK_GLYPH = {
  [INBOX_ASK.DECIDE]: GLYPH.DECIDE,
  [INBOX_ASK.DO]: GLYPH.DO,
  [INBOX_ASK.ANSWER]: GLYPH.ANSWER,
} as const satisfies Record<InboxAsk["type"], Glyph>;

/** What a card's foot stands for: the thread's open ask waiting on the reader, or a reply. */
type FootAsk = InboxAsk | undefined;

/** A card's reply press: "Reply…", or the open ask that waits on the reader, led by its glyph. */
function feedCardPress(ask: FootAsk, onPress: () => void): ReactNode {
  return ask === undefined ? (
    <FeedReplyPress words={REPLY_WORDS} onPress={onPress} />
  ) : (
    <FeedReplyPress
      words={askHeadWords(ask, undefined)}
      glyph={ASK_GLYPH[ask.type]}
      asks
      onPress={onPress}
    />
  );
}

/**
 * The one slot a card ends in: the thread's own box, live on every card on
 * screen, as the panel's feed card holds it (`feedFootOf`), an open ask
 * waiting on the reader standing inside it with its controls; and off
 * screen, or while the thread's box stands elsewhere, as on its own page,
 * its reply press, which draws no field and opens the thread. `box` draws
 * the box, with `press` standing in while the thread is still read.
 */
function FeedFootSlot({
  onScreen,
  ask,
  elsewhere = false,
  onOpenThread,
  box,
}: {
  readonly onScreen: boolean;
  readonly ask: FootAsk;
  readonly elsewhere?: boolean | undefined;
  readonly onOpenThread: () => void;
  readonly box: (press: ReactNode) => ReactNode;
}) {
  const press = feedCardPress(ask, onOpenThread);

  return feedFootOf({ onScreen, elsewhere }) === FEED_FOOT.BOX ? box(press) : press;
}

/** A task thread's box at its card's foot: the Inbox's own, over the thread read whole as its page reads it; `press` while it is still read. */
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

/** A Manager thread's box at its card's foot while its ask `askItemId` waits on the reader: the Inbox's own over the ask's thread, as the thread's page holds it, or the chat's own once the ask, read whole, no longer waits; `press` while it is still read. */
function ManagerAskCardBox({
  askItemId,
  agentId,
  root,
  managerName,
  press,
}: {
  readonly askItemId: string;
  readonly agentId: string;
  readonly root: string;
  readonly managerName: string;
  readonly press: ReactNode;
}) {
  const { listed, readerId } = useInboxThread(askItemId);
  const asks = listed !== undefined && chatAskOf(listed.item, readerId)?.kind === CHAT_ASK.READER;

  // Note that what the reader typed in the chat's box comes into the Inbox's as it takes its place, and goes back with the chat's (`ChatThreadBox`), so a swap drops nothing typed.
  useThreadBoxCarry(
    agentId,
    root,
    asks ? { box: THREAD_BOX.INBOX, itemId: listed.item.id } : undefined,
    undefined,
  );

  if (listed === undefined) return press;

  if (!asks) return <ChatThreadBox agentId={agentId} root={root} />;

  return <InboxItemBox listed={listed} readerId={readerId} agentName={managerName} inCard />;
}

/** The open ask of a row's thread that waits on the reader; none otherwise. */
function rowAsk(item: InboxRow, readerId: string | undefined): FootAsk {
  const asking = openAskOf(item.digest.openAsks);

  if (asking === undefined || !knownAsk(asking.ask) || !readersItem(item, readerId))
    return undefined;

  return asking.ask;
}

/** The Inbox items whose reminder came due, which reading `entry` lets go of, as the feed model weighs them (`feedEntryRead`). */
export function dueItemIds(entry: PhoneFeedEntry): readonly string[] {
  return feedEntryRead(entry).dueItems.map(({ item }) => item.id);
}

/** Clears the reminders `itemIds` name as one write, as reading their entries does, since an item keeps no mark that would read it past its reminder; nothing where none came due. */
export function clearDue(
  itemIds: readonly string[],
  remindMany: (itemIds: readonly string[], until: number | null) => void,
): void {
  if (itemIds.length > 0) remindMany(itemIds, null);
}

/** An entry's key in the feed. */
function entryKey(entry: PhoneFeedEntry): string {
  return entry.key;
}

/** Whether a message is the reader's own. */
function ownMessage(message: ThreadMessage, readerId: string | undefined): boolean {
  return !message.writer.agent && message.writer.id !== undefined && message.writer.id === readerId;
}

/** What the cards act through, read once for the whole feed. */
interface FeedDoors {
  readonly readerId: string | undefined;
  readonly pictureOf: PictureOf;
  /** Opens one Inbox thread by its id: pushed in a compact window, picked beside the list in a regular one. */
  readonly onOpenItem: (id: string) => void;
  readonly drawing: ThreadDrawing;
  /** The press on a message's writer, which opens their page (`useWriterOpen`). */
  readonly writerOpen: ReturnType<typeof useWriterOpen>;
  /** Each card's door telling the feed whether it stands in view, by its key, which reads it as the reader views it (`useFeedViewReads`). */
  readonly inView: (key: string) => (inView: boolean) => void;
  /** Tells the feed a card's thread was opened, by its key, which lets go of its reminders come due, as viewing it does (`useFeedViewReads`). */
  readonly opened: (key: string) => void;
  /** Remind me about this on a card's messages, each the thread's one reminder (`useRemind`'s `messageMenu`), and Remove reminder on those of a card whose reminder came due (`removeDue`). */
  readonly remind: Pick<ReturnType<typeof useRemind>, "messageMenu" | "removeDue">;
  /** Where each card's New stands while the feed stays in front, as the card was first drawn (`@repo/features/new-line-model`). */
  readonly newLines: NewLineHolds;
  /** The replies each card drew while the feed stays in front, so a reply landing adds under them (`@repo/features/shown-replies-model`). */
  readonly shownReplies: ShownHolds;
  /** The lines each Manager card drew while the feed stays in front, its asks' Inbox lines laid in among its replies, so one landing folds none of them away. */
  readonly shownLines: ShownHolds;
  /** The reminder come due each card marked while the feed stays in front, once viewing it let that go (`@repo/features/held-reminder-model`). */
  readonly reminders: HeldReminders;
}

/** `action`, letting go first of the reminder `reminders` holds for the thread of `key`, since what the reader removed is what stands; none where it is none. */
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

/** A message's long press menu offering Mark as unread from it alone, which `onPress` marks, Remove reminder where its card's reminder came due (`removeDue`), and Remind me about this on it (`remind`) where it offers one, as the panel's right-click offers them. */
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

/** Whether a thread's reminder stands on one of its messages, and, where it came due there, when it was for. */
interface MessageReminderOn {
  readonly holds: boolean;
  readonly reminded: MessageReminded | undefined;
}

/** Whether the thread's reminder stands on the message `messageId` names (`holds`), and came due there (`reminded`), as the feed model reads it (`itemMessageReminder`, `threadMessageReminder`), or the feed held one come due there (`held`), marked alone, with no ×. */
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

/**
 * An Inbox item's messages as a card draws them, `thread` read off its row's
 * tail (`inboxThreadMessages`), each as the classic thread draws it
 * (`rowMessageParts`): its files, the pictures its words name as their
 * chips, and the answer a reply carries, the ask's card at its head with
 * its picks checked; each under its writer, a press on whom opens their
 * page; and Mark as unread in its long press, which marks the whole item,
 * since an item keeps one read mark, as the panel's card marks it, beside
 * Remind me about this, which sets the item's reminder on that message,
 * where `reminds`: a task's card offers it, while a Manager's card, whose
 * one reminder is its chat thread's, offers it on the thread's own messages
 * alone, as the panel's Manager card does.
 */
function itemCardMessages(
  item: InboxRow,
  thread: readonly InboxThreadMessage[],
  agent: { readonly name: string; readonly harness: ModelProvider | undefined },
  doors: FeedDoors,
  actions: {
    readonly markUnread: () => void;
    readonly reminds: boolean;
    /** Remove reminder on each message, where the card's reminder came due; none where none did or the item's reminder is not the card's. */
    readonly removeDue?: RowAction | undefined;
    readonly links: RowMessageLinks;
    readonly files: RowFiles;
    /** When the item's reminder that came due was for, as its feed entry kept it, since the feed's item no longer carries it (`itemMessageReminder`). */
    readonly dueAt?: number | undefined;
  },
): readonly ThreadMessage[] {
  const { pictureOf, writerOpen, remind } = doors;

  const standing = itemMessageReminder(item, Date.now(), actions.dueAt);

  // Note that a reminder come due stays marked while the feed stays in front, once viewing the card lets it go, so its line does not drop out from under the reader; one set again on the whole item lets it go.
  // Note that a reminder come due on the whole item stands in the entry's `dueAt` alone, its item no longer carrying its time, so it counts as standing too.
  const held = doors.reminders.held(
    item.id,
    true,
    standing,
    item.remindAt !== undefined || actions.dueAt !== undefined,
  );

  // Note that a message's mark stands for its item's own reminder, so its × removes that alone, whatever else of the card came due.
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
          actions.markUnread,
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

/**
 * `messages` with each member's resolve of an ask without an answer drawn
 * as the classic thread draws it (`chatResolveShown`): a line after the
 * message it stands after, the last written by then, its note where the
 * close carried one; one written before every message drawn folds away
 * with the messages before them.
 */
function withResolveLines<Message extends ThreadMessage>(
  messages: readonly Message[],
  resolves: readonly ChatAskResolve[],
  names: InboxEventNames,
): readonly Message[] {
  if (resolves.length === 0) return messages;

  return messages.map((message, index) => {
    const after = resolves.flatMap((resolve) =>
      messages.findLastIndex((each) => each.at <= resolve.at) === index
        ? [chatResolveShown(resolve, names)]
        : [],
    );

    return after.length === 0
      ? message
      : { ...message, after: [...(message.after ?? []), ...after] };
  });
}

/**
 * What a card's words are drawn with: the feed's, beside the repository its
 * links are named against and what GitHub holds of each pull request and
 * issue they link to, read through its thread's own workspace
 * (`feedThreadPlace`), as the thread it opens draws them. Note that the host
 * holds one read of a page however many cards follow it.
 */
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

/** A task agent's Inbox thread on its card: its latest messages as its row's tail holds them, its root among them where the tail holds the whole thread. */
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
  // Note that an agent the task list holds none of, such as an archived one, is read once by its id, so its messages still wear its harness's mark and its name.
  const agent = useShownAgent(item.agentId);
  const agentName = agent === undefined ? UNLISTED_AGENT : agentNameOf(agent);
  const harness = agent === undefined ? undefined : providerOf(agent.model);
  const { readerId } = doors;
  const task = holderTask(holder);

  const thread = useMemo(
    () => inboxThreadMessages({ ...item, thread: item.digest.tail }, agentName, readerId),
    [item, agentName, readerId],
  );

  // Note that a tail shorter than the most a row carries is the whole thread, so its first message is the root; a longer thread's root is not read until it opens.
  const whole = item.digest.tail.length < INBOX_PREVIEW_TAIL;
  const [rootMessage, ...threadReplies] = thread;

  // Note that the card keeps the replies it drew while the feed stays in front, held as the tail's own messages and drawn afresh each time, so a reply the tail lets go still wears the reminder, menu and media the item gives it now.
  const keptReplies = doors.shownReplies.shown(entry.key, true, whole ? threadReplies : thread, {
    count: FEED_REPLIES_SHOWN,
    partial: !whole,
  });

  const drawnMessages = useMemo(
    () => (whole && rootMessage !== undefined ? [rootMessage, ...keptReplies] : keptReplies),
    [whole, rootMessage, keptReplies],
  );

  // Note that the card reads its messages' files as the thread it opens reads them, so its pictures stand over its words and a member's marker as its picture's chip, those of a held reply the tail let go among them.
  const media = useMemo(() => {
    const tailIds = new Set(thread.map((message) => message.id));

    return messagesMedia([
      ...thread,
      ...drawnMessages.filter((message) => !tailIds.has(message.id)),
    ]);
  }, [thread, drawnMessages]);

  const { tail } = item.digest;

  // Note that a reply's files sent from the phone are drawn from their own bytes until the read carries it, as its thread draws them.
  const pending = useCallback(
    (itemId: string, attachmentId: string) => pendingThreadFile(itemId, attachmentId, tail),
    [tail],
  );

  const files = useThreadMedia(item.id, media, pending);
  const { onOpenItem, opened } = doors;

  const open = useCallback(() => {
    opened(entry.key);
    onOpenItem(item.id);
  }, [opened, onOpenItem, entry.key, item.id]);

  const openThreadOnWeb = useOpenThreadOnWeb(holderWorkspaceId(holder));
  const repository = holderRepository(holder);
  const { onOpenLink } = doors.drawing;

  // Note that the item's reminder is the card's, so its head's ×, its message's, and its messages' long press all remove it.
  const removeDue = useMemo(
    () =>
      entry.due
        ? lettingGo(doors.reminders, item.id, doors.remind.removeDue({ itemIds: [item.id] }))
        : undefined,
    [entry.due, doors.remind, item],
  );

  const memberOf = useMemberFaces(holderWorkspaceId(holder));

  // Note that a member's resolve without an answer stands as the classic thread's line after the message it follows (`withResolveLines`).
  const messages = useMemo(
    () =>
      withResolveLines(
        itemCardMessages(item, drawnMessages, { name: agentName, harness }, doors, {
          markUnread: () => inboxActs.mark(item, true),
          reminds: true,
          dueAt: entry.dueAt,
          removeDue,
          links: { repository, openLink: onOpenLink },
          // Note that a video the system's player cannot read opens its thread on vespin.dev in Safari, which plays it, as the thread's own does.
          files: {
            files,
            openElsewhere: () => openThreadOnWeb({ taskId: task?.id, itemId: item.id }),
          },
        }),
        chatThreadAsk(item, item.digest.tail).resolves,
        { agentName, readerId, memberName: (userId) => memberOf(userId)?.name },
      ),
    [
      memberOf,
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
    ],
  );

  const words = useMemo(() => messages.map((message) => message.words), [messages]);
  const drawing = useCardDrawing(doors.drawing, words, feedThreadPlace(entry, undefined));

  const weighed = messages.map((message) => ({ ...message, own: ownMessage(message, readerId) }));
  const [first, ...rest] = weighed;

  const drawnThread = {
    root: whole ? first : undefined,
    replies: whole ? rest : weighed,
    // Note that the fold counts every reply of the whole thread, those the card draws among them.
    replyCount: whole ? threadReplies.length : undefined,
    // Note that New reads the item's own unread, never a reminder come due, which makes no reply new.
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
  };

  const body = feedCardBody(
    drawnThread,
    // Note that New is weighed over the whole tail, so a reply new to the reader that the card folds still stands it over the replies drawn.
    doors.newLines.line(entry.key, true, newLineOf(tailThread)),
    drawnThread.replies,
  );

  const openPlace = () =>
    router.push(
      onOwnTab(
        task === undefined
          ? iosAgentRoute(item.agentId)
          : iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id }),
      ),
    );

  // Note that the card's pictures are read by their ids under its item, as its thread's are.
  return (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <FeedCard
        place={holderName(holder)}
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
            ask={rowAsk(item, readerId)}
            onOpenThread={open}
            box={(press) => <TaskCardBox itemId={item.id} agentName={agentName} press={press} />}
          />
        )}
        drawing={drawing}
      />
    </PicturesProvider>
  );
}

/** A chat message's still pictures as a card draws them, placed by its words (`chatCardPictures`): the rest over its words, and each its words name by a marker as its chip there, read as the rest are. */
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
    // Note that a person's words are drawn as marked, each picture they put in named there as its chip (`chatCardPictures`).
    ...(placed === undefined ? undefined : { words: placed.words }),
    media: (placed?.pictures ?? []).map((picture) => chatPictureMedia(picture, refOf, retry)),
    wordPictures,
    wordPicture,
  };
}

/** A chat message's still picture as a card draws it: a kept one read by its id through the Manager's pictures, as its chat reads it, and a carried one by its bytes. */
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

/** Whether a reply of the reader's is on its way in the thread `root`: sent there, and neither refused, which the card's box marks, nor landed. */
function goingIn(sent: ManagerChatSending, root: string): boolean {
  return sent.threadRoot === root && sent.refused === undefined;
}

/** A reply of the reader's on its way as the message its row will be: theirs, at when it was sent, under the key it went under, carrying its files' bytes, so its pictures stand as they will once it lands. */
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

/** A Manager's chat message as a card draws it, under its writer: the Manager by its face, or a member by their picture, with the still pictures it carried placed by its words, as its chat places them: each its words name by a marker as its chip there, and the rest over its words. */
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

/**
 * A Manager's chat thread on its card: its root, the fold of its earlier
 * replies and its latest three, as the threads read carries them, New after
 * the reader's mark on it; Mark as read and Remind me on the thread alone
 * (`thread`), each message's long press offering Mark as unread from it, the
 * mark moved to just before it on that thread, as the chat's own act does;
 * and at its foot the thread's box, the Inbox's over its newest ask waiting
 * on the reader, as the thread's page holds one, or the chat's own
 * (`FeedFootSlot`).
 */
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
  const { readerId, pictureOf, writerOpen } = doors;
  const { agentId, rootId } = entry.thread;
  const manager = useAgentRow(agentId);
  const memberOf = useMemberFaces(manager?.workspaceId);
  // Note that the chat is read as the host already holds it, followed by the card's box while it stands on screen, never by the card itself.
  const chatSelect = useMemo(() => selectManagerChat(agentId), [agentId]);
  const chat = useQuery({ ...appStateQuery, select: chatSelect }).data?.rows;

  // Note that the reader's replies the chat already holds stand in the card from the draw their line on its way goes in, ahead of the threads read (`withChatReplies`).
  const read = useMemo(
    () => withChatReplies(entry.thread, chat?.messages, readerId),
    [entry.thread, chat?.messages, readerId],
  );

  // Note that the card keeps the replies it drew while the feed stays in front, the threads read carrying only the latest, so a reply landing adds under them; each is drawn from it afresh, its menu weighed as the thread stands now.
  const heldReplies = doors.shownReplies.shown(entry.key, true, read.replies, {
    count: FEED_REPLIES_SHOWN,
    partial: true,
  });

  const thread = useMemo(() => {
    // Note that a held reply the latest let go into the replies its asks are keyed by is drawn from that newest copy, so an edit to it is drawn.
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

  // Note that a reply the threads read already holds is drawn as its row alone, though the chat read has not let its line go yet.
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

  // Note that the thread's pictures are read through the Manager's, as its chat reads them, and read ahead as the card lands.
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

  // Each ask's messages as its row's tail holds them, and the files they draw, read under the ask's own item.
  const askThreads = useMemo(
    () =>
      asks.map(({ item }) => {
        const read = inboxThreadMessages({ ...item, thread: item.digest.tail }, name, readerId);

        // Note that an ask held for another member reads its options' media too, which its held card draws.
        return {
          item,
          thread: read,
          itemId: item.id,
          media: [...messagesMedia(read), ...openAskMedia(rowItem(item))],
        };
      }),
    [asks, name, readerId],
  );

  // Note that a reply's files sent from the phone are drawn from their own bytes until the read carries it, as its thread draws them.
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

  // An ask's item's files as its lines and its held card read them, under the ask's own item, since the card's pictures are the Manager's.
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

  // Note that a mark goes as the panel's feed sends it, on the thread alone, saying so where it did not go.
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
        // Note that every mark of the thread, a swipe's too, shares its root as its subject, so a Try again of an older one never undoes a later one.
        subject: { kind: WRITE_SUBJECT.THREAD_READ, id: rootId },
      },
    );

  // Note that each ask's Inbox replies, its answer among them, are laid among the thread's own messages by when each was written (`chatThreadLines`), read off its row's tail, each drawn as a task card draws its item's, the ask's card at its answer's head with its picks checked.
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

  // Note that the card stands for the thread and its asks alike, so its Remove reminder removes whichever of their reminders came due, and one still ahead stands.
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

  // Note that a chat message's mark stands for the thread's own reminder, so its × removes that alone, and stands while the mark does, however the thread was read since.
  const removeThread = lettingGo(
    doors.reminders,
    entry.key,
    doors.remind.removeDue({ itemIds: [], thread: reminder }),
  )?.onPress;

  // Note that an ask's Inbox lines draw their files as its thread does, read under the ask's own item, since the card's pictures are the Manager's.
  const inboxMessages = new Map(
    askThreads.flatMap(({ item, thread: read }) =>
      itemCardMessages(item, read, { name, harness: undefined }, doors, {
        markUnread: () => inboxActs.mark(item, true),
        reminds: false,
        removeDue,
        links: askLinks,
        files: askFiles(item.id),
      }).map((message) => [message.id, message] as const),
    ),
  );

  const now = Date.now();
  const standing = threadMessageReminder(thread, now);

  // Note that the thread's reminder come due stays marked while the feed stays in front, once viewing the card lets it go; a reminder the thread's reading settled still stands in its row, so only one set again for later lets it go.
  const heldMark = doors.reminders.held(
    entry.key,
    true,
    standing,
    thread.remindAt !== null && thread.remindAt > now,
  );

  // Note that a chat message carrying an ask that waits on another member stands it held under its words, as the panel's card does.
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
                // Note that the card's Remove reminder takes the thread's own only where it came due, so one still ahead keeps its own Remove under Change reminder.
                removedElsewhere: removeDue !== undefined && threadDue,
              }),
              removeDue,
            ),
          )
        : line.kind === CHAT_THREAD_LINE.RESOLVED
          ? // Note that a resolve draws its note where it carried one, its line following it (`withResolveLines`).
            line.resolve.note === undefined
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

    // Note that a chat line wears the thread's reminder mark, and an Inbox line its item's, as the item's card marks it.
    const reminded =
      line.kind === CHAT_THREAD_LINE.CHAT
        ? reminderOn(standing, line.message.id, removeThread, heldMark).reminded
        : drawn?.reminded;

    return drawn === undefined
      ? []
      : [{ ...drawn, held: held ?? drawn.held, own: ownMessage(drawn, readerId), reminded }];
  });

  const messages = withResolveLines(
    laidMessages,
    lines.flatMap((line) => (line.kind === CHAT_THREAD_LINE.RESOLVED ? [line.resolve] : [])),
    { agentName: name, readerId, memberName: (userId) => memberOf(userId)?.name },
  );

  // Note that the reader's replies on their way stand after the thread's messages until their rows land, as the chat's thread stands them, from the same `sending` its page reads.
  const sending = going.map((sent) => {
    // Note that a reply on its way draws its pictures from the bytes it carries, as its row will once it lands.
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

  // Note that the root stands first whatever was written before it, so a line laid ahead of it stands after it among the replies.
  const root = messages.find((message) => message.id === thread.root.id);
  const replies = [...messages.filter((message) => message !== root), ...sending];

  // Note that a resolve is a row of its own only where it carried a note; its line stands under the message it follows (`withResolveLines`).
  const rows = lines.filter(
    (line) => line.kind !== CHAT_THREAD_LINE.RESOLVED || line.resolve.note !== undefined,
  );

  const laidIn = rows.length - 1 - thread.replies.length + sending.length;

  const weighed = {
    root,
    replies,
    // Note that the Inbox lines laid in count among the thread's replies, so the fold counts what the card leaves out of the whole log.
    replyCount: thread.replyCount + laidIn,
    // Note that New reads the thread's own unread, never a reminder come due or a folded ask's, which makes no reply new.
    unread: thread.unread,
    readThrough: thread.readThrough,
  };

  // Note that the card keeps the lines it drew, its asks' Inbox lines among its replies, each drawn afresh, and stands the reader's replies on their way after them, never held, so a send's temporary row goes once its own lands.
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

  // The newest of the thread's asks that waits on the reader, which its box holds.
  const asking = asks.findLast(({ item }) => rowAsk(item, readerId) !== undefined)?.item;
  const ask = asking === undefined ? undefined : rowAsk(asking, readerId);
  const elsewhere = useThreadBoxClaimed(agentId, rootId);

  // Note that the card's pictures are read by their ids under the Manager, as its chat's are.
  return (
    <PicturesProvider
      owner={PICTURE_OWNER.AGENT}
      ownerId={agentId}
      kind={PRODUCT_PICTURE_KIND.AGENT}
    >
      <FeedCard
        place={name}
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
            ask={ask}
            elsewhere={elsewhere}
            onOpenThread={open}
            box={(press) =>
              asking === undefined ? (
                <ChatThreadBox agentId={agentId} root={rootId} />
              ) : (
                <ManagerAskCardBox
                  askItemId={asking.id}
                  agentId={agentId}
                  root={rootId}
                  managerName={name}
                  press={press}
                />
              )
            }
          />
        )}
        drawing={drawing}
      />
    </PicturesProvider>
  );
}

/** What leads a task thread's place on its card's band, as the panel's card leads it: its task's status ring, or, on no task, the agent that posted it, a Manager's face or a coder's harness. */
function holderMark(holder: InboxAnyHolder): FeedPlaceMark {
  if ("task" in holder) return { status: holder.task.status };

  return { face: holder.agent.face, harness: providerOf(holder.agent.model) };
}

/** An agent the reader started that failed, on its card: its task's name heading it, the failed mark and its name, a press opening it. */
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
      words={`${name} ${FAILED_WORDS}`}
      at={entry.failedAt}
      now={doors.drawing.now}
      onOpen={openAgent}
      onInView={doors.inView(entry.key)}
    />
  );
}

/** The open Inbox items of an entry that Resolve closes (`itemsOf`). */
function openItemsOf(entry: PhoneFeedEntry): readonly InboxRow[] {
  return itemsOf(entry).filter((item) => item.status === INBOX_STATUS.OPEN);
}

/** The Inbox items of an entry its read mark reaches: its item, or the asks folded into its thread; none for an agent that failed. */
function itemsOf(entry: PhoneFeedEntry): readonly InboxRow[] {
  return feedEntryRead(entry).items;
}

/**
 * What a swipe across each card reveals, as the Inbox's rows reveal theirs.
 * From the leading edge, Mark as read, which reads the card's own items, a
 * Manager thread's folded asks among them, by their marks, a reminder come
 * due let go, and a Manager thread or a failed
 * agent by its own read mark; or Mark as unread, an item by its mark and a
 * Manager thread from its latest message, as its card's own Mark as unread
 * marks it from one, an agent's failure keeping no mark unread could set.
 * From the trailing edge, Resolve, while something of it stands open, which
 * closes its item, or every open ask folded into its thread, unanswered, as
 * the panel's E does. A mark that did not go says so with Try again.
 */
function useFeedSwipes(): (entry: PhoneFeedEntry) => FeedSwipes {
  const acts = useInboxActs();
  const hostActs = useHostActs();
  const write = useWrite();

  return useCallback(
    (entry: PhoneFeedEntry) => {
      // Note that a Manager thread's marks share one subject, its root, so a Try again of an older mark never undoes a later one.
      const markAgent = (
        marked: Parameters<(typeof hostActs)[typeof ACT_KIND.AGENTS_MARK_READ]>[0],
      ) => {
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
      };

      // Note that the card's own items are read one by one (`readEach`), since Mark all as read's one write reads every item of the account: a read notice whose reminder came due acknowledged too, but a read one never marked read again, which would read past an update landing meanwhile.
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
      const open = openItemsOf(entry);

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
        trailing:
          open.length === 0
            ? []
            : [
                {
                  label: RESOLVE,
                  symbol: GLYPH.RESOLVED,
                  tone: ROW_ACTION_TONE.DONE,
                  // Note that one open item resolves as a row's does, its Undo standing as it is pressed, so a later swipe's stands over it; several close as one write with one Undo, which a notice per item would each replace (`resolveMany`).
                  onPress: () => {
                    const [only] = open;

                    if (open.length === 1 && only !== undefined) acts.resolve(only);
                    else acts.resolveMany(open);
                  },
                },
              ],
      };
    },
    [acts, hostActs, write],
  );
}

/** One entry's card, by what it is. */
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

/**
 * The feed's list: a card for each entry in the order given, read again on
 * a pull, `empty` standing in their place where none is. A card's links
 * open in the app by the feed's workspace, as a thread's do.
 */
export function InboxFeedList({
  entries,
  readerId,
  workspaceId,
  onOpenItem,
  onRefresh,
  empty,
  narrowing,
  scopes,
  messageMenu,
  removeDue,
}: {
  readonly entries: readonly PhoneFeedEntry[];
  /** Whether the feed lists what needs the reader or what is unread alone, which brings in no card counted as new as it turns. */
  readonly narrowing: boolean;
  /** The feed's lists, Needs you, Unread, and All, standing first under the title. */
  readonly scopes: ListScopes;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onOpenItem: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly empty: ReactNode | undefined;
  /** Remind me about this on a message, from the Remind me its root holds above the layouts, so a picker open across a rotation or a fold stays open (`InboxListScreen`). */
  readonly messageMenu: ReturnType<typeof useRemind>["messageMenu"];
  /** Remove reminder on a due card's messages, from the same Remind me (`useRemind`'s `removeDue`). */
  readonly removeDue: ReturnType<typeof useRemind>["removeDue"];
}) {
  const pictureOf = useMemberPictures();
  const writerOpen = useWriterOpen();
  const swipesOf = useFeedSwipes();
  const openLink = useOpenLink(workspaceId);
  const drawing = useMemo(() => ({ onOpenLink: openLink }), [openLink]);
  // Note that a card is read as the reader views it, which settles nothing else, so the feed offers no Mark as read or Remind me at a card's head.
  const { inView, opened } = useFeedViewReads(entries);
  const remind = useMemo(() => ({ messageMenu, removeDue }), [messageMenu, removeDue]);
  // Note that each card's New stands where it stood as the card was first drawn for as long as the feed stays in front, and is weighed afresh as the feed comes back to it, as Slack's New line stands.
  const [newLines, setNewLines] = useState(newLineHolds);
  // Note that each card keeps the reminder come due it marked for as long as the feed stays in front, and draws what stands as the feed comes back to it.
  const [reminders, setReminders] = useState(heldReminders);
  // Note that each card keeps the replies it drew for as long as the feed stays in front, so a reply landing folds none away, and weighs the latest afresh as the feed comes back to it.
  const [shownReplies, setShownReplies] = useState(shownHolds);
  const [shownLines, setShownLines] = useState(shownHolds);

  useFocusEffect(
    useCallback(() => {
      setNewLines(newLineHolds());
      setReminders(heldReminders());
      setShownReplies(shownHolds());
      setShownLines(shownHolds());
    }, []),
  );

  const card = useCallback(
    (entry: PhoneFeedEntry) => (
      <FeedEntryCard
        key={entry.key}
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
    ],
  );

  return (
    <FeedList
      entries={entries}
      keyOf={entryKey}
      card={card}
      swipesOf={swipesOf}
      onRefresh={onRefresh}
      empty={empty}
      narrowing={narrowing}
      scopes={scopes}
    />
  );
}
