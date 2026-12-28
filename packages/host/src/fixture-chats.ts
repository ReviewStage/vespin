import type { ManagerChatSending } from "@repo/features/agent-view";
import {
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_REACTION_FACES } from "@repo/features/manager-chat-view";
import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import type { AppHostRead, AppManagerChat, AppManagerChatThread, AppState } from "./app-state.js";
import type { DrawnManagerThread } from "./manager-threads-pool.js";
import { pinnedRootsOf } from "./message-caps.js";
import { drawnSend } from "./message-writes.js";
import type { PooledMessage } from "./messages-pool.js";
import { POOL_INDEX, POOL_KIND, type PoolRow, UNSEQUENCED } from "./pool-rows.js";

type Replier = NonNullable<PooledMessage["thread"]>["repliers"][number];

export function faceEmoji(kind: string): string {
  const face = Object.entries(MANAGER_CHAT_REACTION_FACES).find(([named]) => named === kind);

  return face?.[1].emoji ?? kind;
}

export function askOf(item: InboxItem, message: InboxMessage): PooledMessage["ask"] {
  const { ask } = message;

  if (ask === undefined) return null;
  const answered = (item.thread ?? []).some((each) => each.answers?.ask === message.id);

  return answered ? { ...ask, status: INBOX_ASK_STATUS.ANSWERED } : ask;
}

interface ChatAsk {
  readonly item: InboxItem;
  readonly twin: InboxMessage;
}

function chatAskOf(
  items: readonly InboxItem[],
  agentId: string,
  chatId: string,
): ChatAsk | undefined {
  const item = items.find((each) => each.agentId === agentId && each.key === chatId);

  const twin = (item?.thread ?? []).find(
    (message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT && message.ask !== undefined,
  );

  return item === undefined || twin === undefined ? undefined : { item, twin };
}

function askedItemOf(item: InboxItem): NonNullable<PooledMessage["item"]> {
  const asked = {
    id: item.id,
    agentId: item.agentId,
    key: item.key,
    title: item.title,
    revision: item.revision,
    status: item.status,
    closedReason: item.closedReason ?? null,
    closedBy: item.closedBy ?? null,
    settledAt: item.settledAt ?? null,
    updatedAt: item.updatedAt,
  };

  return item.waitsOn === undefined ? asked : { ...asked, waitsOn: item.waitsOn };
}

function chatThreadOf(message: ManagerChatLiveMessage): PooledMessage["thread"] {
  const { thread } = message;

  return thread === undefined
    ? null
    : {
        ...thread,
        repliers: thread.repliers.map((replier) => ({
          userId: replier.kind === MANAGER_CHAT_AUTHOR.PERSON ? replier.userId : null,
          ...replier,
        })),
      };
}

function chatReactionFields(message: ManagerChatLiveMessage) {
  const reactions = message.reactions ?? [];

  return {
    reactionKinds: reactions.map(({ kind }) => kind),
    reactionCounts: reactions.map(({ count }) => count),
    reactionsReacted: reactions.map(({ reacted }) => reacted),
    reactionEmoji: reactions.map(({ kind, emoji }) => emoji ?? faceEmoji(kind)),
    reactorKinds: reactions.flatMap(({ kind, by }) => (by ?? []).map(() => kind)),
    reactorNames: reactions.flatMap(({ by }) => by ?? []),
    reactorUserIds: reactions.flatMap(({ by, byUserIds }) =>
      (by ?? []).map((_, at) => byUserIds?.[at] ?? ""),
    ),
  };
}

function chatRow(
  agentId: string,
  message: ManagerChatLiveMessage,
  items: readonly InboxItem[],
): PooledMessage {
  const asked = chatAskOf(items, agentId, message.id);
  const twin = message.inboxMessageId ?? asked?.twin.id;

  const item =
    asked?.item ?? items.find((each) => (each.thread ?? []).some((said) => said.id === twin));

  const id = twin ?? message.id;

  return {
    id,
    itemId: item?.id ?? null,
    agentId,
    chatId: message.id,
    seq: message.seq,
    clientKey: message.clientKey,
    author:
      message.authorKind === MANAGER_CHAT_AUTHOR.PERSON
        ? INBOX_MESSAGE_AUTHOR.MEMBER
        : INBOX_MESSAGE_AUTHOR.AGENT,
    userId: message.authorUserId,
    name: message.authorName,
    text: message.text,
    ...(asked === undefined ? undefined : { itemText: asked.twin.text }),
    ask: asked === undefined ? null : askOf(asked.item, asked.twin),
    answers: message.answers ?? null,
    addresseeId: null,
    addresseeName: null,
    attachments: message.attachments,
    threadRoot: message.threadRoot,
    broadcast: message.broadcast,
    turnId: message.turnId,
    lineId: message.lineId,
    growing: false,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    ...chatReactionFields(message),
    pinnedAt: message.pinnedAt ?? null,
    pinnedByName: message.pinnedByName ?? null,
    pinnedById: message.pinnedById ?? null,
    thread: chatThreadOf(message),
    viaClientId: message.viaClientId ?? null,
    viaName: message.viaName ?? null,
    ...(message.intent === undefined ? undefined : { intent: message.intent }),
    ...(message.settlesAsk === undefined ? undefined : { settlesAsk: message.settlesAsk }),
    slackMirrored: message.slackMirrored ?? false,
    slackThreadUrl: message.slackThreadUrl ?? null,
    ...(message.slackWritten === undefined ? undefined : { slackWritten: message.slackWritten }),
    slackMessageUrl: message.slackMessageUrl ?? null,
    slackAuthorPicture: message.slackAuthorPicture ?? null,
    slackUnsent: message.slackUnsent ?? null,
    item: asked === undefined ? null : askedItemOf(asked.item),
    files: [],
    topLevel: message.threadRoot === null || message.broadcast,
  };
}

function threadRow(
  { root, replies, askedEarlier, ...thread }: ManagerThreadView,
  items: readonly InboxItem[],
): DrawnManagerThread {
  const row = (message: ManagerChatLiveMessage) => chatRow(thread.agentId, message, items);
  const drawn = row(root);

  return {
    ...thread,
    id: drawn.id,
    rootMessageId: drawn.id,
    root: drawn,
    replies: [...askedEarlier, ...replies].map(row),
  };
}

function pinnedRowsOf(rows: readonly PooledMessage[]): readonly PooledMessage[] {
  const roots = pinnedRootsOf(rows);

  return rows.filter((row) => roots.has(row.threadRoot ?? row.chatId ?? ""));
}

export type StagedChats = Readonly<Record<string, AppHostRead<AppManagerChat>>>;

export type StagedThreads = Readonly<Record<string, AppHostRead<AppManagerChatThread>>>;

const NO_ITEMS: readonly InboxItem[] = [];

function sendingRow(
  agentId: string,
  { clientKey, text, sentAt, sentBy, threadRoot, attachments, refused }: ManagerChatSending,
): PooledMessage {
  const row = drawnSend(
    { clientKey, itemId: null, agentId, chatId: clientKey, text, attachments, threadRoot },
    sentBy === undefined ? undefined : { userId: sentBy, name: null },
    sentAt,
  );

  return refused === undefined ? row : { ...row, refused };
}

function withRows(
  state: AppState,
  index: typeof POOL_INDEX.CHAT | typeof POOL_INDEX.PINNED,
  laid: Readonly<Record<string, AppHostRead<readonly PoolRow[]>>>,
): AppState[typeof LIVE_READ.POOL_ROWS] {
  const pooled = state[LIVE_READ.POOL_ROWS];
  const messages = pooled[POOL_KIND.MESSAGE];

  return {
    ...pooled,
    [POOL_KIND.MESSAGE]: { ...messages, [index]: { ...messages?.[index], ...laid } },
  };
}

function chatRowsHeld(state: AppState, agentId: string): readonly PooledMessage[] | undefined {
  // SAFETY: a chat's place holds message rows alone.
  return state[LIVE_READ.POOL_ROWS][POOL_KIND.MESSAGE]?.[POOL_INDEX.CHAT]?.[agentId]?.rows as
    | readonly PooledMessage[]
    | undefined;
}

function threadRowsHeld(
  state: AppState,
  agentId: string,
  root: string,
): readonly PooledMessage[] | undefined {
  // SAFETY: a thread's place holds message rows alone.
  return state[LIVE_READ.POOL_THREAD][agentId]?.[root]?.rows as
    | readonly PooledMessage[]
    | undefined;
}

function inChat(rows: readonly PooledMessage[]): readonly PooledMessage[] {
  return rows.filter((row) => row.topLevel);
}

const NO_REPLIES: NonNullable<PooledMessage["thread"]> = {
  count: 0,
  lastAt: null,
  repliers: [],
  asked: [],
};

function replierKey({ kind, userId, name }: Pick<Replier, "kind" | "userId" | "name">): string {
  return kind === MANAGER_CHAT_AUTHOR.AGENT ? kind : (userId ?? name);
}

function withReplies(root: PooledMessage, rows: readonly PooledMessage[]): PooledMessage {
  const landed = rows
    .filter((row) => row.threadRoot === root.chatId && row.seq !== UNSEQUENCED)
    .toSorted((one, other) => one.seq - other.seq);

  if (landed.length === 0) return root;
  const held = root.thread ?? NO_REPLIES;
  const said = landed.filter((reply) => reply.itemId === null || reply.answers === null);
  const repliers = new Map(held.repliers.map((replier) => [replierKey(replier), replier]));

  for (const { author, userId, name, createdAt } of said) {
    const replier = {
      kind:
        author === INBOX_MESSAGE_AUTHOR.MEMBER
          ? MANAGER_CHAT_AUTHOR.PERSON
          : MANAGER_CHAT_AUTHOR.AGENT,
      userId,
      name: name ?? "",
      firstAt: createdAt,
    };

    const key = replierKey(replier);

    if (!repliers.has(key)) repliers.set(key, replier);
  }

  return {
    ...root,
    thread: {
      count: held.count + said.length,
      lastAt: said.reduce<number | null>(
        (last, { createdAt }) => Math.max(last ?? createdAt, createdAt),
        held.lastAt,
      ),
      repliers: [...repliers.values()],
      asked: [
        ...held.asked,
        ...landed.flatMap(({ item, chatId }) => (item === null || chatId === null ? [] : [chatId])),
      ],
    },
  };
}

function threadsOf(
  rows: readonly PooledMessage[],
  said: Pick<AppHostRead<unknown>, "kept" | "failed">,
) {
  return Object.fromEntries(
    rows.flatMap((named) => {
      const replies = rows.filter((row) => row.threadRoot === named.chatId);
      const unread = replies.length === 0 && (named.thread?.count ?? 0) > 0;

      return unread ? [] : [[named.chatId, { ...said, rows: [...replies, named] }] as const];
    }),
  );
}

export function withStagedChats<State extends AppState>(
  state: State,
  chats: StagedChats,
  items: readonly InboxItem[] = NO_ITEMS,
): State {
  const laid = Object.entries(chats).map(([agentId, { rows: chat, ...said }]) => {
    if (chat === undefined) return { agentId, said, rows: undefined };
    const asked = [...items, ...(chat.asks ?? [])];
    const messages = chat.messages.map((message) => chatRow(agentId, message, asked));

    return {
      agentId,
      said,
      rows: [
        ...(chat.sending ?? []).map((sending) => sendingRow(agentId, sending)),
        ...messages.map((row) => (row.thread === null ? withReplies(row, messages) : row)),
      ],
    };
  });

  const read = laid.flatMap(({ agentId, said, rows }) =>
    rows === undefined ? [] : [{ agentId, said, rows }],
  );

  const chatted = {
    ...state,
    [LIVE_READ.POOL_ROWS]: withRows(
      state,
      POOL_INDEX.CHAT,
      Object.fromEntries(
        laid.map(({ agentId, said, rows }) => [
          agentId,
          rows === undefined ? said : { ...said, rows: inChat(rows) },
        ]),
      ),
    ),
    [LIVE_READ.POOL_THREAD]: {
      ...state[LIVE_READ.POOL_THREAD],
      ...Object.fromEntries(
        read.map(({ agentId, said, rows }) => [
          agentId,
          { ...state[LIVE_READ.POOL_THREAD][agentId], ...threadsOf(rows, said) },
        ]),
      ),
    },
  };

  return {
    ...chatted,
    [LIVE_READ.POOL_ROWS]: withRows(
      chatted,
      POOL_INDEX.PINNED,
      Object.fromEntries(read.map(({ agentId, rows }) => [agentId, { rows: pinnedRowsOf(rows) }])),
    ),
  };
}

export function withStagedThreads<State extends AppState>(
  state: State,
  agentId: string,
  threads: StagedThreads,
  items: readonly InboxItem[] = NO_ITEMS,
): State {
  const chat = chatRowsHeld(state, agentId);

  const laid = Object.entries(threads).map(([named, { rows: thread, ...said }]) => {
    if (thread === undefined) return [named, said] as const;
    const { root, messages, asks } = thread;
    const asked = [...items, ...(asks ?? [])];
    const replies = messages.map((message) => chatRow(agentId, message, asked));

    const rooted =
      root === undefined
        ? []
        : [
            (root.thread === undefined ? chat?.find((row) => row.chatId === root.id) : undefined) ??
              chatRow(agentId, root, asked),
          ];

    const own = [...replies, ...rooted];

    const rows =
      root === undefined || named === root.id ? own : own.filter((row) => row.chatId === named);

    return [named, { ...said, rows }] as const;
  });

  const held = state[LIVE_READ.POOL_THREAD];

  return {
    ...state,
    [LIVE_READ.POOL_THREAD]: {
      ...held,
      [agentId]: { ...held[agentId], ...Object.fromEntries(laid) },
    },
  };
}

export function withStagedReaderThreads<State extends AppState>(
  state: State,
  readerId: string,
  { rows, ...said }: AppHostRead<ManagerThreadsPageView>,
  items: readonly InboxItem[] = NO_ITEMS,
): State {
  const pooled = state[LIVE_READ.POOL_ROWS];
  const listed = pooled[POOL_KIND.MANAGER_THREAD]?.[POOL_INDEX.WHOLE];

  const read =
    rows === undefined
      ? said
      : { ...said, rows: rows.threads.map((each) => threadRow(each, items)) };

  return {
    ...state,
    [LIVE_READ.POOL_ROWS]: {
      ...pooled,
      [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { ...listed, [readerId]: read } },
    },
  };
}

export function withReaderThreadsMapped(
  state: AppState,
  step: (thread: DrawnManagerThread) => DrawnManagerThread,
): AppState[typeof LIVE_READ.POOL_ROWS] {
  const pooled = state[LIVE_READ.POOL_ROWS];
  const listed = pooled[POOL_KIND.MANAGER_THREAD]?.[POOL_INDEX.WHOLE] ?? {};

  return {
    ...pooled,
    [POOL_KIND.MANAGER_THREAD]: {
      [POOL_INDEX.WHOLE]: Object.fromEntries(
        Object.entries(listed).map(([readerId, read]) => [
          readerId,
          read.rows === undefined
            ? read
            : // SAFETY: the whole list of Manager threads holds that kind's rows alone.
              { ...read, rows: (read.rows as readonly DrawnManagerThread[]).map(step) },
        ]),
      ),
    },
  };
}

function withRowsSaid<State extends AppState>(
  state: State,
  agentId: string,
  said: readonly PooledMessage[],
): State {
  const chat = chatRowsHeld(state, agentId);

  if (chat === undefined || said.length === 0) return state;
  const pooled = state[LIVE_READ.POOL_THREAD];
  const threads = pooled[agentId] ?? {};
  const roots = new Set(said.flatMap(({ threadRoot }) => threadRoot ?? []));

  return {
    ...state,
    [LIVE_READ.POOL_ROWS]: withRows(state, POOL_INDEX.CHAT, {
      [agentId]: { rows: [...inChat(said), ...chat.map((row) => withReplies(row, said))] },
    }),
    [LIVE_READ.POOL_THREAD]: {
      ...pooled,
      [agentId]: {
        ...threads,
        ...threadsOf(inChat(said), {}),
        ...Object.fromEntries(
          [...roots].map((root) => [
            root,
            {
              ...threads[root],
              rows: [
                ...said.filter((row) => row.threadRoot === root),
                ...(
                  threadRowsHeld(state, agentId, root) ?? chat.filter((row) => row.chatId === root)
                ).map((row) => withReplies(row, said)),
              ],
            },
          ]),
        ),
      },
    },
  };
}

export function withChatMessages<State extends AppState>(
  state: State,
  agentId: string,
  messages: readonly ManagerChatLiveMessage[],
): State {
  return withRowsSaid(
    state,
    agentId,
    messages.map((message) => chatRow(agentId, message, NO_ITEMS)),
  );
}

export function withChatSending<State extends AppState>(
  state: State,
  agentId: string,
  sending: readonly ManagerChatSending[],
): State {
  return withRowsSaid(
    state,
    agentId,
    sending.map((line) => sendingRow(agentId, line)),
  );
}
