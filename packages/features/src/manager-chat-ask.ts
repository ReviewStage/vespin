// manager-chat-ask.ts -- the ask a Manager's chat message carries: the Manager's own Inbox item whose key is the message's id, and where its ask stands for the reader.

import { AGENT_KIND, type AgentKind } from "./agent-wire.js";
import { answerOf } from "./inbox-draft.js";
import { type InboxKnownAsk, knownAsk, readersItem } from "./inbox-list-model.js";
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
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "./manager-chat-live.js";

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
} as const;

/** One line of a Manager's chat thread, in the order `chatThreadLines` lays them. */
export type ChatThreadLine<Message, Item> =
  | { readonly kind: typeof CHAT_THREAD_LINE.CHAT; readonly message: Message }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.INBOX;
      /** The ask's item, whose Inbox thread the message stands on. */
      readonly item: Item;
      readonly message: InboxMessage;
    };

/** An ask of a Manager's chat thread as `chatThreadLines` reads it: its item, and as much of its Inbox thread as the read carries. */
export interface ChatThreadAsk<Item> {
  readonly item: Item;
  readonly thread: readonly InboxMessage[];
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

/** An Inbox message laid among a thread's chat messages: the chat message it follows, by its index, -1 for one before them all. */
interface LaidInboxMessage<Item> {
  readonly after: number;
  readonly item: Item;
  readonly message: InboxMessage;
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
  const laid = asks.flatMap(({ item, thread }): LaidInboxMessage<Item>[] => {
    const asked = chatAskMessage(item);

    if (asked === undefined) return [];
    const floor = at.get(asked) ?? -1;

    return thread.flatMap((message) =>
      message.author === INBOX_MESSAGE_AUTHOR.MEMBER && !mirrored.has(message.id)
        ? [
            {
              after: Math.max(
                floor,
                messages.findLastIndex((chat) => chat.createdAt <= message.createdAt),
              ),
              item,
              message,
            },
          ]
        : [],
    );
  });

  // Note that the lines following one chat message keep the order they were written in.
  const following = new Map<number, ChatThreadLine<Message, Item>[]>();

  for (const { after, item, message } of laid.toSorted((one, other) =>
    inboxThreadOrder(one.message, other.message),
  )) {
    following.set(after, [
      ...(following.get(after) ?? []),
      { kind: CHAT_THREAD_LINE.INBOX, item, message },
    ]);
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

/** The replier of one line of a thread; none for an Inbox message whose member's account is gone. */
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
 * reply. `replies` are the thread's chat replies, oldest first, without its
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
    (line) => line.kind === CHAT_THREAD_LINE.CHAT || line.message.answers !== undefined,
  );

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
    lastAt:
      lines.length === 0 ? undefined : Math.max(...lines.map((line) => line.message.createdAt)),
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
