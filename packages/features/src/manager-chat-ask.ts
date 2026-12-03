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
  type ManagerChatThreadSummary,
  type ManagerChatThreadView,
} from "./manager-chat-live.js";

const CHAT_MESSAGE_ID = /^[0-9a-f]{8}$/u;

export const CHAT_ASK = {
  READER: "reader",
  OTHER: "other",
  ANSWERED: "answered",
} as const;

export const CHAT_THREAD_LINE = {
  CHAT: "chat",
  INBOX: "inbox",
  RESOLVED: "resolved",
} as const;

export interface ChatAskResolve {
  readonly key: string;
  readonly id: string;
  readonly closer: InboxCloser | undefined;
  readonly note: InboxMessage | undefined;
  readonly at: number;
}

export type ChatThreadLine<Message, Item> =
  | { readonly kind: typeof CHAT_THREAD_LINE.CHAT; readonly message: Message }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.INBOX;
      readonly item: Item;
      readonly message: InboxMessage;
    }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.RESOLVED;
      readonly item: Item;
      readonly resolve: ChatAskResolve;
    };

export interface ChatThreadAsk<Item> {
  readonly item: Item;
  readonly thread: readonly InboxMessage[];
  readonly resolves: readonly ChatAskResolve[];
}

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
      readonly reply: InboxMessage;
    };

export function chatAskMessage(item: Pick<InboxItem, "key">): string | undefined {
  return CHAT_MESSAGE_ID.test(item.key) ? item.key : undefined;
}

export function managerAskMessage(
  item: Pick<InboxItem, "key">,
  kind: AgentKind | undefined,
): string | undefined {
  return kind === AGENT_KIND.MANAGER ? chatAskMessage(item) : undefined;
}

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

interface LaidLine<Line> {
  readonly after: number;
  readonly createdAt: number;
  readonly id: string;
  readonly line: Line;
}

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

export type ChatThreadReplier =
  | { readonly kind: typeof MANAGER_CHAT_AUTHOR.AGENT; readonly name: string }
  | {
      readonly kind: typeof MANAGER_CHAT_AUTHOR.PERSON;
      readonly userId: string | null;
      readonly name: string;
    };

export interface ChatThreadReplies {
  readonly count: number;
  readonly lastAt: number | undefined;
  readonly repliers: readonly ChatThreadReplier[];
}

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

function chatThreadLineAt(line: ChatThreadLine<{ readonly createdAt: number }, unknown>): number {
  return line.kind === CHAT_THREAD_LINE.RESOLVED ? line.resolve.at : line.message.createdAt;
}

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

/**
 * A thread's replies as the row it stands on summarizes them where its
 * replies are not read (`ManagerChatThreadSummary`): the summary's count,
 * time, and repliers, with the answers and resolves given in the Inbox to
 * the asks it carries beside them, which are no chat rows, each replier
 * once in the order they first replied, as `chatThreadReplies` counts them
 * where the replies are read.
 */
export function chatThreadSummaryReplies<Item extends Pick<InboxItem, "key">>(
  summary: ManagerChatThreadSummary,
  asks: readonly ChatThreadAsk<Item>[],
): ChatThreadReplies {
  const lines = chatThreadLines<
    {
      readonly id: string;
      readonly createdAt: number;
      readonly authorKind: ManagerChatAuthor;
      readonly authorUserId: string | null;
      readonly authorName: string;
    },
    Item
  >([], asks).filter(
    (line) => line.kind !== CHAT_THREAD_LINE.INBOX || line.message.answers !== undefined,
  );

  const times = lines.map(chatThreadLineAt);

  const firsts = [
    ...summary.repliers.map(({ firstAt, ...replier }) => ({ replier, at: firstAt })),
    ...lines.flatMap((line) => {
      const replier = replierOf(line);

      return replier === undefined ? [] : [{ replier, at: chatThreadLineAt(line) }];
    }),
  ].toSorted((one, other) => one.at - other.at);

  const seen = new Set<string>();
  const repliers: ChatThreadReplier[] = [];

  for (const { replier } of firsts) {
    const who =
      replier.kind === MANAGER_CHAT_AUTHOR.AGENT
        ? MANAGER_CHAT_AUTHOR.AGENT
        : (replier.userId ?? replier.name);

    if (seen.has(who)) continue;
    seen.add(who);
    repliers.push(replier);
  }

  const latest = [...(summary.lastAt === null ? [] : [summary.lastAt]), ...times];

  return {
    count: summary.count + lines.length,
    lastAt: latest.length === 0 ? undefined : Math.max(...latest),
    repliers,
  };
}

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

export interface ChatAskSeed {
  readonly id: string;
  readonly digest: InboxDigest;
  readonly authorName: string;
}

interface AskSeededChat<Page extends ManagerChatPageView> {
  readonly page: Page;
  readonly root: string;
}

function askWordsOf(digest: InboxDigest): InboxMessage | undefined {
  return [...digest.openAsks, ...digest.tail]
    .filter((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT)
    .toSorted((a, b) => a.createdAt - b.createdAt)[0];
}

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

/**
 * `page` with a thread read on its own laid among its messages: the thread's
 * root and its replies, each once, newest first as a page holds them, so a
 * chat whose pages hold its replies among its messages draws a thread whose
 * root stands below its newest page without reading the pages above it. A
 * message the page holds keeps the page's copy, the newer read of it.
 */
export function threadSeededChat<Page extends ManagerChatPageView>(
  page: Page,
  thread: {
    readonly messages: ManagerChatThreadView["messages"];
    readonly root?: ManagerChatLiveMessage | undefined;
  },
): Page {
  const held = new Set(page.messages.map((message) => message.id));

  const laid = [...(thread.root === undefined ? [] : [thread.root]), ...thread.messages].filter(
    (message) => !held.has(message.id),
  );

  if (laid.length === 0) return page;

  return { ...page, messages: [...page.messages, ...laid].toSorted((a, b) => b.seq - a.seq) };
}

/** A thread's replies a reader draws and the cursor its next older page is read before. */
export interface ThreadReplies {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly before?: number | undefined;
}

/**
 * A thread's replies as a reader without gaps draws them: those held over
 * its newest gap, a run with no reply missing, and the cursor its next older
 * page is read before, that gap's `above`, whose page the host lays into
 * the gap; the replies held under it stand once the gap closes. Where none
 * stands, the replies and their cursor as held.
 */
export function threadAboveGaps(thread: {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly before?: number | undefined;
  readonly gaps?: readonly { readonly above: number }[] | undefined;
}): ThreadReplies {
  const gaps = thread.gaps ?? [];

  if (gaps.length === 0) return { messages: thread.messages, before: thread.before };
  const above = Math.max(...gaps.map((gap) => gap.above));

  return {
    messages: thread.messages.filter((message) => message.seq >= above),
    before: above,
  };
}
