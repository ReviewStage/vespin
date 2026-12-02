// manager-chat-ask.ts -- the ask a Manager's chat message carries: the Manager's own Inbox item whose key is the message's id, and where its ask stands for the reader.

import { AGENT_KIND, type AgentKind } from "./agent-wire.js";
import type { InboxDigest } from "./inbox-digest.js";
import { answerOf } from "./inbox-draft.js";
import {
  INBOX_THREAD_EVENT,
  type InboxCloser,
  type InboxEventNames,
  type InboxKnownAsk,
  type InboxThreadEventShown,
  inboxEventShown,
  inboxThreadEvents,
  knownAsk,
  readersItem,
} from "./inbox-list-model.js";
import {
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  type InboxPerson,
  inboxThreadOrder,
  inboxWaitsOn,
  openAskOf,
} from "./inbox-wire.js";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAuthor,
  type ManagerChatLiveMessage,
  type ManagerChatPageView,
} from "./manager-chat-live.js";

/**
 * A Manager's chat message id: eight lowercase hex digits, which is also a
 * valid Inbox key. Note that a key the agent named by hand, a slug, never
 * reads as one, so today's items never match a message.
 */
const CHAT_MESSAGE_ID = /^[0-9a-f]{8}$/u;

/** Where a chat message's ask stands for the reader. */
export const CHAT_ASK = {
  /** Open, waiting on the reader, who answers it in the thread's box. */
  READER: "reader",
  /** Open, waiting on another member, held still under the message. */
  OTHER: "other",
  /** Answered, the answer left on the message. */
  ANSWERED: "answered",
} as const;

/** What a line of a Manager's chat thread is (`chatThreadLines`). */
export const CHAT_THREAD_LINE = {
  /** One of the chat's own messages. */
  CHAT: "chat",
  /** A member's message on the Inbox thread of an ask one of the chat's messages carries: an answer, or a reply sent there. */
  INBOX: "inbox",
  /** A member resolving an ask one of the chat's messages carries without an answer, which stands where an answer would. */
  RESOLVED: "resolved",
} as const;

/**
 * A member's resolve of an ask without an answer, as the classic Inbox's
 * thread says it in a line of its own (`inboxThreadEvents`): keyed by the
 * ask's message, or by the item for a close that withdrew no ask; the id of
 * the row it stands as (`id`), which no message drawn beside it shares: the
 * note the close carried, the message a reminder on it stands on, or, for
 * a close that carried none, the item itself, which offers no reminder; who
 * resolved it, where known; the note the close carried, where it carried
 * one; and when: where the read does not say, as for a close before its
 * time was kept, when the item was settled, or last changed.
 */
export interface ChatAskResolve {
  readonly key: string;
  readonly id: string;
  readonly closer: InboxCloser | undefined;
  readonly note: InboxMessage | undefined;
  readonly at: number;
}

/** One line of a Manager's chat thread, in the order `chatThreadLines` lays them. */
export type ChatThreadLine<Message, Item> =
  | { readonly kind: typeof CHAT_THREAD_LINE.CHAT; readonly message: Message }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.INBOX;
      /** The ask's item, whose Inbox thread the message stands on. */
      readonly item: Item;
      readonly message: InboxMessage;
    }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.RESOLVED;
      /** The resolved ask's item. */
      readonly item: Item;
      readonly resolve: ChatAskResolve;
    };

/** An ask of a Manager's chat thread as `chatThreadLines` reads it: its item, as much of its Inbox thread as the read carries, and each resolve of it without an answer that thread holds (`chatThreadAsk`). */
export interface ChatThreadAsk<Item> {
  readonly item: Item;
  readonly thread: readonly InboxMessage[];
  readonly resolves: readonly ChatAskResolve[];
}

/**
 * An ask of a Manager's chat thread, `item` with as much of its Inbox
 * thread as the read carries, its resolves read off it as the classic
 * Inbox's thread reads them (`inboxThreadEvents`). Note that resolves that
 * carried no note all stand as the item (`ChatAskResolve.id`), so only the
 * latest of them is kept: each earlier one was undone by a later ask that
 * opened the item again.
 */
export function chatThreadAsk<Item extends Omit<InboxItem, "thread">>(
  item: Item,
  thread: readonly InboxMessage[],
): ChatThreadAsk<Item> {
  const lines = [...inboxThreadEvents({ ...item, thread }, thread).values()].flat();

  const read = lines.flatMap((line): ChatAskResolve[] =>
    line.kind === INBOX_THREAD_EVENT.RESOLVED
      ? [
          {
            key: line.key,
            id: line.note?.id ?? item.id,
            closer: line.closer,
            note: line.note,
            at: line.at ?? item.settledAt ?? item.updatedAt,
          },
        ]
      : [],
  );

  const resolves = read.filter(
    (resolve, at) => read.findLastIndex((each) => each.id === resolve.id) === at,
  );

  return { item, thread, resolves };
}

/** A chat message's ask as its message and thread draw it. */
export type ChatAsk =
  | { readonly kind: typeof CHAT_ASK.READER; readonly item: InboxItem; readonly ask: InboxKnownAsk }
  | {
      readonly kind: typeof CHAT_ASK.OTHER;
      readonly item: InboxItem;
      readonly ask: InboxKnownAsk;
      readonly waitsOn: InboxPerson;
    }
  | {
      readonly kind: typeof CHAT_ASK.ANSWERED;
      readonly item: InboxItem;
      readonly ask: InboxKnownAsk;
      readonly answers: InboxAnswers;
      /** The member's message that answered it, its note and files with it. */
      readonly reply: InboxMessage;
    };

/** The chat message an item's ask stands on, a thread's root or a reply in it: its key, where the key is a chat message's id; none for a key of any other shape. */
export function chatAskMessage(item: Pick<InboxItem, "key">): string | undefined {
  return CHAT_MESSAGE_ID.test(item.key) ? item.key : undefined;
}

/** The chat message a row of `item` opens the thread of, root or reply: its key, where its agent is a Manager (`kind`) and the key a chat message's id; none for any other item. */
export function managerAskMessage(
  item: Pick<InboxItem, "key">,
  kind: AgentKind | undefined,
): string | undefined {
  return kind === AGENT_KIND.MANAGER ? chatAskMessage(item) : undefined;
}

/** A Manager's items that stand on a chat message, by the message's id; `items` are the Manager's own, on no task. */
export function chatAsksByMessage(
  items: readonly InboxItem[],
  managerId: string,
): ReadonlyMap<string, InboxItem> {
  const byMessage = new Map<string, InboxItem>();

  for (const item of items) {
    const message = item.agentId === managerId ? chatAskMessage(item) : undefined;

    if (message !== undefined) byMessage.set(message, item);
  }

  return byMessage;
}

/** A line laid among a thread's chat messages: the chat message it follows, by its index, -1 for one before them all, and the time and id it is ordered by among the lines following that one. */
interface LaidLine<Line> {
  readonly after: number;
  readonly createdAt: number;
  readonly id: string;
  readonly line: Line;
}

/**
 * A Manager's chat thread as one log, written in order: its chat messages
 * `messages`, oldest first, as the chat holds them, with each member's
 * message on the Inbox thread of one of its `asks` (an answer, or a reply
 * sent there while the ask stood open in the thread's box) laid in among
 * them as an Inbox thread lays its messages, by when it was written
 * (`inboxThreadOrder`). Each stands after the chat message its ask's item
 * is keyed by, where `messages` carry it, and after every chat message
 * written before it or at the same instant, so it stands before the chat
 * messages written after it. The Manager's own copy of its ask on the Inbox
 * thread is left out, since the chat message is the ask's own place, and so
 * is an Inbox message a chat row of the thread mirrors (its
 * `inboxMessageId`), which stands as that row: a row of `held`, every chat
 * row the reader holds of the thread, `messages` where it names none, so a
 * card that folds a reply out of `messages` draws no copy of it either.
 * Each member's resolve of an ask without an answer is laid in the same
 * way, where the resolve was, as an answer would be, the note it carried
 * drawn with it rather than as a message of its own.
 *
 * Note that the chat's rows and an Inbox thread's messages are both dated by
 * the service's clock, so their `createdAt` compare; a chat row's `seq` is
 * the chat's alone. `asks` are the thread's own, items keyed by a message of
 * the thread, which may stand among those `messages` leave out, as a card's
 * folded replies; an item keyed by no chat message is left out.
 */
export function chatThreadLines<
  Message extends {
    readonly id: string;
    readonly createdAt: number;
    readonly inboxMessageId?: string | null;
  },
  Item extends Pick<InboxItem, "key">,
>(
  messages: readonly Message[],
  asks: readonly ChatThreadAsk<Item>[],
  held: readonly Pick<Message, "inboxMessageId">[] = messages,
): readonly ChatThreadLine<Message, Item>[] {
  const at = new Map(messages.map((message, index) => [message.id, index] as const));
  const mirrored = new Set(held.flatMap((row) => row.inboxMessageId ?? []));

  // Note that the last chat message written by `createdAt`, its time or before, is the one it follows, never one before its ask's own message.
  const laid = asks.flatMap(
    ({ item, thread, resolves }): LaidLine<ChatThreadLine<Message, Item>>[] => {
      const asked = chatAskMessage(item);

      if (asked === undefined) return [];
      const floor = at.get(asked) ?? -1;

      const afterAt = (createdAt: number) =>
        Math.max(
          floor,
          messages.findLastIndex((chat) => chat.createdAt <= createdAt),
        );

      const notes = new Set(resolves.flatMap(({ note }) => (note === undefined ? [] : [note.id])));

      const replies = thread.flatMap((message): LaidLine<ChatThreadLine<Message, Item>>[] =>
        message.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
        !mirrored.has(message.id) &&
        !notes.has(message.id)
          ? [
              {
                after: afterAt(message.createdAt),
                createdAt: message.createdAt,
                id: message.id,
                line: { kind: CHAT_THREAD_LINE.INBOX, item, message },
              },
            ]
          : [],
      );

      const resolved = resolves.map(
        (resolve): LaidLine<ChatThreadLine<Message, Item>> => ({
          after: afterAt(resolve.at),
          createdAt: resolve.at,
          id: resolve.id,
          line: { kind: CHAT_THREAD_LINE.RESOLVED, item, resolve },
        }),
      );

      return [...replies, ...resolved];
    },
  );

  // Note that the lines following one chat message keep the order they were written in.
  const following = new Map<number, ChatThreadLine<Message, Item>[]>();

  for (const { after, line } of laid.toSorted(inboxThreadOrder)) {
    following.set(after, [...(following.get(after) ?? []), line]);
  }

  const inboxAfter = (index: number) => following.get(index) ?? [];

  return [
    ...inboxAfter(-1),
    ...messages.flatMap((message, index): ChatThreadLine<Message, Item>[] => [
      { kind: CHAT_THREAD_LINE.CHAT, message },
      ...inboxAfter(index),
    ]),
  ];
}

/** Who wrote a reply of a Manager's chat thread: the Manager, or a person by their account where it stands, each by the name their reply stands under. */
export type ChatThreadReplier =
  | { readonly kind: typeof MANAGER_CHAT_AUTHOR.AGENT; readonly name: string }
  | {
      readonly kind: typeof MANAGER_CHAT_AUTHOR.PERSON;
      readonly userId: string | null;
      readonly name: string;
    };

/** A thread's replies as its summary counts them: how many, when the latest came, and who wrote them, each once, in the order they first replied. */
export interface ChatThreadReplies {
  readonly count: number;
  readonly lastAt: number | undefined;
  readonly repliers: readonly ChatThreadReplier[];
}

/** A resolve as a client draws it among a thread's messages, the classic Inbox's own line (`inboxEventShown`): the resolver by name, "resolved this without an answer", and when, under the resolve's own row id. */
export function chatResolveShown(
  resolve: ChatAskResolve,
  names: InboxEventNames,
): InboxThreadEventShown {
  return inboxEventShown(
    {
      kind: INBOX_THREAD_EVENT.RESOLVED,
      key: resolve.id,
      closer: resolve.closer,
      note: resolve.note,
      at: resolve.at,
    },
    names,
  );
}

/** When a line of a thread was written: its message's time, or its resolve's. */
function chatThreadLineAt(line: ChatThreadLine<{ readonly createdAt: number }, unknown>): number {
  return line.kind === CHAT_THREAD_LINE.RESOLVED ? line.resolve.at : line.message.createdAt;
}

/** The replier of one line of a thread; none for an Inbox message whose member's account is gone, or a resolve whose resolver is not named. */
function replierOf(
  line: ChatThreadLine<
    {
      readonly authorKind: ManagerChatAuthor;
      readonly authorUserId: string | null;
      readonly authorName: string;
    },
    unknown
  >,
): ChatThreadReplier | undefined {
  if (line.kind === CHAT_THREAD_LINE.RESOLVED) {
    const { closer } = line.resolve;

    return closer?.name === undefined
      ? undefined
      : { kind: MANAGER_CHAT_AUTHOR.PERSON, userId: closer.userId, name: closer.name };
  }

  if (line.kind === CHAT_THREAD_LINE.INBOX) {
    const { member } = line.message;

    return member === undefined
      ? undefined
      : { kind: MANAGER_CHAT_AUTHOR.PERSON, userId: member.userId, name: member.name };
  }

  const { message } = line;

  return message.authorKind === MANAGER_CHAT_AUTHOR.AGENT
    ? { kind: MANAGER_CHAT_AUTHOR.AGENT, name: message.authorName }
    : { kind: MANAGER_CHAT_AUTHOR.PERSON, userId: message.authorUserId, name: message.authorName };
}

/**
 * The replies of a Manager's chat thread as its summary says them, every
 * client alike: the lines its tab lays under its root (`chatThreadLines`),
 * its chat replies and the answers its asks were given in the Inbox, so the
 * count is what the reader finds open beside it and an answer's writer
 * stands among the faces, as Slack's thread bar counts and faces every
 * reply. A member's resolve of an ask without an answer stands where its
 * answer would, so it counts as one and its resolver stands among them too. `replies` are the thread's chat replies, oldest first, without its
 * root, and `asks` the asks its root and replies carry, with their Inbox
 * threads.
 */
export function chatThreadReplies<
  Message extends {
    readonly id: string;
    readonly createdAt: number;
    readonly inboxMessageId?: string | null;
    readonly authorKind: ManagerChatAuthor;
    readonly authorUserId: string | null;
    readonly authorName: string;
  },
  Item extends Pick<InboxItem, "key">,
>(replies: readonly Message[], asks: readonly ChatThreadAsk<Item>[]): ChatThreadReplies {
  // Note that a member's message there that answers nothing stands only as the chat row mirroring it, as the tab lays it.
  const lines = chatThreadLines(replies, asks).filter(
    (line) => line.kind !== CHAT_THREAD_LINE.INBOX || line.message.answers !== undefined,
  );

  const times = lines.map(chatThreadLineAt);

  const seen = new Set<string>();
  const repliers: ChatThreadReplier[] = [];

  for (const line of lines) {
    const replier = replierOf(line);

    if (replier === undefined) continue;

    const who =
      replier.kind === MANAGER_CHAT_AUTHOR.AGENT
        ? MANAGER_CHAT_AUTHOR.AGENT
        : (replier.userId ?? replier.name);

    if (seen.has(who)) continue;
    seen.add(who);
    repliers.push(replier);
  }

  return {
    count: lines.length,
    lastAt: times.length === 0 ? undefined : Math.max(...times),
    repliers,
  };
}

/** The answered ask of an answered item, as its last answer left it; none where the read carries no answer to a known ask. */
function answeredAsk(item: InboxItem): ChatAsk | undefined {
  const thread = item.thread ?? [];
  const asked = thread.findLast((message) => message.ask?.status === INBOX_ASK_STATUS.ANSWERED);
  const reply = asked === undefined ? undefined : answerOf(thread, asked.id);
  const answers = reply?.answers;

  if (asked?.ask === undefined || reply === undefined || answers === undefined) return undefined;

  return knownAsk(asked.ask)
    ? { kind: CHAT_ASK.ANSWERED, item, ask: asked.ask, answers, reply }
    : undefined;
}

/**
 * Where `item`'s ask stands for `readerId`: open and theirs, open and
 * another member's, or answered; none where it asks nothing (a notice), asks
 * what this build does not know, or was taken back.
 */
export function chatAskOf(item: InboxItem, readerId: string | undefined): ChatAsk | undefined {
  if (item.status === INBOX_STATUS.ANSWERED) return answeredAsk(item);

  const asking = item.status === INBOX_STATUS.OPEN ? openAskOf(item.thread ?? []) : undefined;
  const ask = asking !== undefined && knownAsk(asking.ask) ? asking.ask : undefined;

  if (ask === undefined) return undefined;

  const waitsOn = inboxWaitsOn(item);

  return readersItem(item, readerId) || waitsOn === undefined
    ? { kind: CHAT_ASK.READER, item, ask }
    : { kind: CHAT_ASK.OTHER, item, ask, waitsOn };
}

/** The ask a chat thread's page lays in before its chat answers (`askSeededChat`): the chat message it stands on, its Inbox row's digest, and the Manager's name its message is drawn under. */
export interface ChatAskSeed {
  readonly id: string;
  readonly digest: InboxDigest;
  readonly authorName: string;
}

/** A chat page as a thread draws it before its chat answers (`askSeededChat`), and the root of the thread it opens on. */
interface AskSeededChat<Page extends ManagerChatPageView> {
  readonly page: Page;
  readonly root: string;
}

/** The Manager's message a chat ask's Inbox thread opened with, which carries the chat message's words: the oldest of the agent's among those the row's digest holds; none where it holds none. */
function askWordsOf(digest: InboxDigest): InboxMessage | undefined {
  return [...digest.openAsks, ...digest.tail]
    .filter((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT)
    .toSorted((a, b) => a.createdAt - b.createdAt)[0];
}

/**
 * A Manager's chat `page` as one of its threads draws it before the chat
 * answers this session, and the root of the thread `named` opens on. Where
 * the page holds no message `ask` stands on, such as an ask newer than what
 * the phone kept, that message is laid in from the ask's Inbox row, its
 * words and when it was written as the thread the ask opened says them, as
 * the newest, so the thread draws at once and the chat's answer replaces it
 * in place: in `named`'s thread where the page holds `named` and the ask is
 * one of its replies, and as a thread's root otherwise. The root is
 * `named`'s own thread where the page holds `named`, and `named` itself
 * where nothing names it.
 */
export function askSeededChat<Page extends ManagerChatPageView>(
  page: Page,
  named: string,
  ask: ChatAskSeed,
): AskSeededChat<Page> {
  const held = page.messages.find((message) => message.id === named);
  const heldRoot = held === undefined ? undefined : (held.threadRoot ?? held.id);
  const words = askWordsOf(ask.digest);

  if (words === undefined || page.messages.some((message) => message.id === ask.id))
    return { page, root: heldRoot ?? named };

  const threadRoot = ask.id !== named && heldRoot !== undefined ? heldRoot : null;

  const seeded: ManagerChatLiveMessage = {
    id: ask.id,
    seq: (page.messages[0]?.seq ?? 0) + 1,
    clientKey: "",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: ask.authorName,
    text: words.text,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: words.createdAt,
    editedAt: null,
  };

  return {
    page: { ...page, messages: [seeded, ...page.messages] },
    root: threadRoot ?? ask.id,
  };
}
