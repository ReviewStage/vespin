// inbox-feed.tsx -- the Inbox as one feed, as the panel draws it: a card for each thread the reader is in, task agents' Inbox threads and Manager chat threads alike, and one for each agent they started that failed, newest activity first, in an order that holds while the screen stands.

import { askHeadWords, INBOX_BOX_WORDS } from "@repo/features/inbox-ask-words";
import { INBOX_PREVIEW_TAIL, type InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  type FeedManagerThread,
  type FeedTaskThread,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderTask,
  INBOX_READ_MARK,
  type InboxAnyHolder,
  inboxThreadMessages,
  knownAsk,
  readersItem,
} from "@repo/features/inbox-list-model";
import { INBOX_ASK, type InboxAsk, openAskOf } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import { READ_MARK } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import {
  type BarAction,
  FeedCard,
  FeedList,
  FeedNotice,
  FeedReplyPress,
  feedCardBody,
  GLYPH,
  type Glyph,
  ROW_ACTION_TONE,
  type ThreadDrawing,
  type ThreadMessage,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useMemo } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import type { PhoneFeedEntry } from "../inbox/use-inbox-feed.js";
import { type PictureOf, useMemberPictures } from "../member-pictures.js";
import { useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow, useTaskRow } from "../tasks/task-windows.js";
import { useWrite } from "../use-write.js";
import type { useRemind } from "./inbox-remind.js";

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

/**
 * The one slot a card ends in, chosen here alone: the reply press, which
 * opens the thread with its box, saying the open ask that waits on the
 * reader where one does. Note that the thread's own box, its ask's controls
 * in its head, could stand here instead (`ThreadComposer`); a phone's feed
 * stands the press, so no card holds a live box of its own.
 */
function feedCardFoot(ask: FootAsk, onOpen: () => void): ReactNode {
  return ask === undefined ? (
    <FeedReplyPress words={REPLY_WORDS} onPress={onOpen} />
  ) : (
    <FeedReplyPress
      words={askHeadWords(ask, undefined)}
      glyph={ASK_GLYPH[ask.type]}
      asks
      onPress={onOpen}
    />
  );
}

/** The open ask of a row's thread that waits on the reader; none otherwise. */
function rowAsk(item: InboxRow, readerId: string | undefined): FootAsk {
  const asking = openAskOf(item.digest.openAsks);

  if (asking === undefined || !knownAsk(asking.ask) || !readersItem(item, readerId))
    return undefined;

  return asking.ask;
}

/** The Inbox items whose reminder came due, which reading `entry` lets go of, as the feed model weighs them: a thread's own item where its reminder came due (`due`), a Manager thread's asks whose reminder did (`dueAsks`), and none for a failed agent. */
export function dueItemIds(entry: PhoneFeedEntry): readonly string[] {
  if (entry.kind === FEED_ENTRY.TASK_THREAD) return entry.due ? [entry.item.id] : [];

  return entry.kind === FEED_ENTRY.MANAGER_THREAD ? entry.dueAsks : [];
}

/** Clears the reminders `itemIds` name as one write, as reading their entries does, since an item keeps no mark that would read it past its reminder; nothing where none came due. */
export function clearDue(
  itemIds: readonly string[],
  remindMany: (itemIds: readonly string[], until: number | null) => void,
): void {
  if (itemIds.length > 0) remindMany(itemIds, null);
}

/** Whether a message is the reader's own. */
function ownMessage(message: ThreadMessage, readerId: string | undefined): boolean {
  return !message.writer.agent && message.writer.id !== undefined && message.writer.id === readerId;
}

/** What the cards act through, read once for the whole feed. */
interface FeedDoors {
  readonly readerId: string | undefined;
  readonly pictureOf: PictureOf;
  readonly remind: ReturnType<typeof useRemind>;
  /** Opens one Inbox thread by its id: pushed in a compact window, picked beside the list in a regular one. */
  readonly onOpenItem: (id: string) => void;
  readonly drawing: ThreadDrawing;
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
  const agent = useAgentRow(item.agentId);
  const agentName = agent === undefined ? UNLISTED_AGENT : agentNameOf(agent);
  const harness = agent === undefined ? undefined : providerOf(agent.model);
  const { readerId, pictureOf } = doors;
  const task = holderTask(holder);

  const messages = useMemo(
    () =>
      inboxThreadMessages({ ...item, thread: item.digest.tail }, agentName, readerId).map(
        (message): ThreadMessage => ({
          ...message,
          // Note that a card draws a message's words alone, its files standing in the thread it opens.
          media: [],
          stamp: undefined,
          writer: {
            ...message.writer,
            id: message.writer.agent ? undefined : message.writer.userId,
            picture: message.writer.agent ? undefined : pictureOf(message.writer.userId),
            harness: message.writer.agent ? harness : undefined,
          },
        }),
      ),
    [item, agentName, readerId, pictureOf, harness],
  );

  // Note that a tail shorter than the most a row carries is the whole thread, so its first message is the root; a longer thread's root is not read until it opens.
  const whole = item.digest.tail.length < INBOX_PREVIEW_TAIL;
  const weighed = messages.map((message) => ({ ...message, own: ownMessage(message, readerId) }));
  const [first, ...rest] = weighed;

  const body = feedCardBody({
    root: whole ? first : undefined,
    replies: whole ? rest : weighed,
    replyCount: whole ? rest.length : undefined,
    unread: entry.unread,
  });

  const open = () => doors.onOpenItem(item.id);

  // Note that reading a thread whose reminder came due clears it too (`clearDue`).
  const markRead: BarAction | undefined = entry.unread
    ? {
        label: INBOX_READ_MARK.READ,
        symbol: GLYPH.MARK_READ,
        onPress: () => {
          inboxActs.mark(item, false);
          clearDue(dueItemIds(entry), inboxActs.remindMany);
        },
      }
    : undefined;

  const openPlace = () =>
    router.push(
      onOwnTab(
        task === undefined
          ? iosAgentRoute(item.agentId)
          : iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id }),
      ),
    );

  return (
    <FeedCard
      place={holderName(holder)}
      onOpenPlace={openPlace}
      unread={entry.unread}
      remind={doors.remind.itemMenu(item)}
      markRead={markRead}
      thread={body}
      onOpenThread={open}
      foot={feedCardFoot(rowAsk(item, readerId), open)}
      drawing={doors.drawing}
    />
  );
}

/** A Manager's chat message as a card draws it, under its writer: the Manager by its face, or a member by their picture. */
function chatMessage(
  message: ManagerThreadMessage,
  manager: { readonly name: string; readonly face: ManagerThreadView["managerFace"] },
  pictureOf: PictureOf,
  menu: ThreadMessage["menu"],
): ThreadMessage {
  const agent = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const userId = message.authorUserId ?? undefined;

  return {
    id: message.id,
    writer: agent
      ? {
          name: manager.name,
          agent: true,
          manager: manager.face === null ? undefined : { face: manager.face, working: false },
        }
      : { name: message.authorName, agent: false, id: userId, picture: pictureOf(userId) },
    at: message.createdAt,
    words: message.text,
    typed: !agent,
    media: [],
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
 * and its foot the thread's open ask waiting on the reader, or a reply.
 */
function ManagerThreadCard({
  entry,
  doors,
}: {
  readonly entry: FeedManagerThread<InboxAnyHolder, InboxRow>;
  readonly doors: FeedDoors;
}) {
  const { thread, asks } = entry;
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const acts = useHostActs();
  const write = useWrite();
  const inboxActs = useInboxActs();
  const { readerId, pictureOf } = doors;
  const name = thread.managerTitle ?? UNNAMED_MANAGER;
  const { agentId, rootId } = thread;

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
      { refused: (answer) => ("failure" in answer ? MARK_REFUSED : undefined), retry: true },
    );

  const messages = [thread.root, ...thread.replies].map((message) => {
    const drawn = chatMessage(message, { name, face: thread.managerFace }, pictureOf, [
      [
        {
          label: INBOX_READ_MARK.UNREAD,
          symbol: GLYPH.MARK_UNREAD,
          tone: ROW_ACTION_TONE.READ,
          onPress: () => mark(READ_MARK.UNREAD, message),
        },
      ],
    ]);

    return { ...drawn, own: ownMessage(drawn, readerId) };
  });

  const [root, ...replies] = messages;

  const body = feedCardBody({
    root,
    replies,
    replyCount: thread.replyCount,
    unread: entry.unread,
    readThrough: thread.readThrough,
  });

  const open = () =>
    router.push({
      pathname: onOwnTab(MANAGER_THREAD_ROUTE),
      params: { id: agentId, root: rootId },
    });

  // Note that reading the thread reads its asks too, and clears the reminders of theirs the model says came due (`dueAsks`), those still ahead kept, as the panel's feed does.
  const markRead: BarAction | undefined = entry.unread
    ? {
        label: INBOX_READ_MARK.READ,
        symbol: GLYPH.MARK_READ,
        onPress: () => {
          mark(READ_MARK.READ);
          inboxActs.markAll(asks.map(({ item }) => item));
          clearDue(dueItemIds(entry), inboxActs.remindMany);
        },
      }
    : undefined;

  const ask = asks.map(({ item }) => rowAsk(item, readerId)).findLast((each) => each !== undefined);

  return (
    <FeedCard
      place={name}
      onOpenPlace={() => router.push(onOwnTab(iosAgentRoute(agentId)))}
      unread={entry.unread}
      remind={doors.remind.threadMenu({
        agentId,
        rootId,
        remindAt: entry.remindAt,
        asks: asks.map(({ item }) => item),
      })}
      markRead={markRead}
      thread={body}
      onOpenThread={open}
      foot={feedCardFoot(ask, open)}
      drawing={doors.drawing}
    />
  );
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
      onOpenPlace={() =>
        task === undefined
          ? openAgent()
          : router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id })))
      }
      words={`${name} ${FAILED_WORDS}`}
      at={entry.failedAt}
      now={doors.drawing.now}
      onOpen={openAgent}
    />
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
  remind,
  onOpenItem,
  onRefresh,
  empty,
}: {
  readonly entries: readonly PhoneFeedEntry[];
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly remind: ReturnType<typeof useRemind>;
  readonly onOpenItem: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly empty: ReactNode | undefined;
}) {
  const pictureOf = useMemberPictures();
  const openLink = useOpenLink(workspaceId);
  const drawing = useMemo(() => ({ onOpenLink: openLink }), [openLink]);
  const doors: FeedDoors = { readerId, pictureOf, remind, onOpenItem, drawing };

  return (
    <FeedList onRefresh={onRefresh} empty={empty}>
      {entries.map((entry) => (
        <FeedEntryCard key={entry.key} entry={entry} doors={doors} />
      ))}
    </FeedList>
  );
}
