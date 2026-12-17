import { AGENT_KIND, type AgentKind } from "./agent-wire.js";
import {
  type InboxDigest,
  type InboxRow,
  inboxAskingThread,
  inboxDigestThread,
  inboxRowOf,
  inboxRowThread,
} from "./inbox-digest.js";
import { EMPTY_INBOX_DRAFT } from "./inbox-draft.js";
import {
  ANSWER_TONE,
  answerPicksNothing,
  INBOX_THREAD_EVENT,
  type InboxCloser,
  type InboxEventNames,
  type InboxKnownAsk,
  type InboxThreadEventShown,
  type InboxThreadEventsAfter,
  inboxCloseNotes,
  inboxEventShown,
  inboxReplacedSaid,
  inboxThreadEvents,
  inboxWithdrawNotes,
  knownAsk,
  readersItem,
  SETTLED_SAID,
  type SettledSaid,
  sentStamp,
} from "./inbox-list-model.js";
import {
  type AnswerEdit,
  answerEditOf,
  digestAskedBefore,
  type InboxAnsweredAsk,
  inboxSetAsideAsks,
  threadAnsweredAsk,
  threadAnsweredInWords,
  threadResolvedAsk,
} from "./inbox-settled-asks.js";
import {
  fieldValueWords,
  INBOX_ASK,
  INBOX_MESSAGE_AUTHOR,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  type InboxPerson,
  type InboxReplacement,
  type InboxSettledReason,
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
} from "./manager-chat-live.js";

export const CHAT_MESSAGE_ID = /^[0-9a-f]{8}$/u;

export const CHAT_ASK = {
  READER: "reader",
  OTHER: "other",
} as const;

export const CHAT_THREAD_LINE = {
  CHAT: "chat",
  INBOX: "inbox",
  RESOLVED: "resolved",
  QUIET: "quiet",
} as const;

export const CHAT_ASK_QUIET = {
  WITHDRAWN: "withdrawn",
  REPLACED: "replaced",
} as const;

type ChatAskQuietKind = (typeof CHAT_ASK_QUIET)[keyof typeof CHAT_ASK_QUIET];

export interface ChatAskQuiet {
  readonly key: string;
  readonly kind: ChatAskQuietKind;
  readonly said: SettledSaid;
  readonly why: string | undefined;
  readonly note: InboxMessage | undefined;
  readonly at: number;
  readonly replacement?: ChatAskReplacement | undefined;
}

export interface ChatAskReplacement extends InboxReplacement {
  readonly agentId: string;
}

const CLOSED_WORDS = {
  [INBOX_SETTLED_REASON.TASK_DONE]: "Closed when the task was marked Done",
  [INBOX_SETTLED_REASON.TASK_CANCELED]: "Closed when the task was canceled",
  [INBOX_SETTLED_REASON.AGENT_ARCHIVED]: "Closed when the agent was archived",
  [INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF]: "Handed to Chief of Staff",
} as const satisfies Record<InboxSettledReason, string>;

const CLOSED_BY_REASON: ReadonlyMap<string, string> = new Map(Object.entries(CLOSED_WORDS));

export interface ChatAskResolve {
  readonly key: string;
  readonly id: string;
  readonly closer: InboxCloser | undefined;
  readonly note: InboxMessage | undefined;
  readonly at: number;
}

export type ChatThreadLine<Message, Item> =
  | {
      readonly kind: typeof CHAT_THREAD_LINE.CHAT;
      readonly message: Message;
      readonly asked?: ChatThreadAsk<Item>;
      readonly resolve?: ChatAskResolve;
      readonly withdraw?: ChatAskQuiet;
    }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.INBOX;
      readonly item: Item;
      readonly message: InboxMessage;
    }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.RESOLVED;
      readonly item: Item;
      readonly thread: readonly InboxMessage[];
      readonly resolve: ChatAskResolve;
    };

interface ChatThreadQuietLine {
  readonly kind: typeof CHAT_THREAD_LINE.QUIET;
  readonly key: string;
  readonly quiet: ChatAskQuiet;
}

export interface ChatThreadAsk<Item> {
  readonly item: Item;
  readonly thread: readonly InboxMessage[];
  readonly resolves: readonly ChatAskResolve[];
  readonly quiet?: readonly ChatAskQuiet[];
}

function withdrawnWhy(reason: string): string {
  return CLOSED_BY_REASON.get(reason) ?? reason;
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
            id: line.note?.id ?? line.key,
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

  const quiet = lines.flatMap((line): ChatAskQuiet[] => {
    const at = line.at ?? item.settledAt ?? item.updatedAt;

    switch (line.kind) {
      case INBOX_THREAD_EVENT.WITHDRAWN:
        return [
          {
            key: line.key,
            kind: CHAT_ASK_QUIET.WITHDRAWN,
            said: SETTLED_SAID.WITHDREW,
            why: withdrawnWhy(line.reason),
            note: line.note,
            at,
          },
        ];
      case INBOX_THREAD_EVENT.REPLACED:
        return [
          {
            key: line.key,
            kind: CHAT_ASK_QUIET.REPLACED,
            said: inboxReplacedSaid(line.by, line.replacement),
            why: undefined,
            note: undefined,
            at,
            ...(line.replacement === undefined
              ? undefined
              : { replacement: { ...line.replacement, agentId: item.agentId } }),
          },
        ];
      default:
        return [];
    }
  });

  return { item, thread, resolves, quiet };
}

export type ChatAsk =
  | { readonly kind: typeof CHAT_ASK.READER; readonly item: InboxItem; readonly ask: InboxKnownAsk }
  | {
      readonly kind: typeof CHAT_ASK.OTHER;
      readonly item: InboxItem;
      readonly ask: InboxKnownAsk;
      readonly waitsOn: InboxPerson;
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

interface ChatLaidMessage {
  readonly id: string;
  readonly createdAt: number;
  readonly clientKey?: string | null;
  readonly inboxMessageId?: string | null;
  readonly answers?: InboxAnswers | null;
  readonly authorKind?: ManagerChatAuthor;
  readonly text?: string;
}

interface ChatLineAsks<Item> {
  readonly byMessage: ReadonlyMap<string, ChatThreadAsk<Item>>;
  readonly byNote: ReadonlyMap<
    string,
    { readonly asked: ChatThreadAsk<Item>; readonly resolve: ChatAskResolve }
  >;
  readonly byWithdraw: ReadonlyMap<string, ChatAskQuiet>;
}

function chatLineAsks<Item>(asks: readonly ChatThreadAsk<Item>[]): ChatLineAsks<Item> {
  return {
    byMessage: new Map(
      asks.flatMap((asked) => asked.thread.map((message) => [message.id, asked] as const)),
    ),
    byNote: new Map(
      asks.flatMap((asked) =>
        asked.resolves.flatMap((resolve) =>
          resolve.note === undefined ? [] : [[resolve.note.id, { asked, resolve }] as const],
        ),
      ),
    ),
    byWithdraw: new Map(
      asks.flatMap((asked) =>
        (asked.quiet ?? []).flatMap((quiet) =>
          quiet.note === undefined ? [] : [[quiet.note.id, quiet] as const],
        ),
      ),
    ),
  };
}

function chatLineOf<Message extends ChatLaidMessage, Item>(
  message: Message,
  lineAsks: ChatLineAsks<Item>,
  withdrawRows: ReadonlyMap<string, ChatAskQuiet>,
): ChatThreadLine<Message, Item> {
  const kept = withdrawRows.get(message.id);

  if (kept !== undefined) return { kind: CHAT_THREAD_LINE.CHAT, message, withdraw: kept };
  const noted = message.inboxMessageId ?? undefined;
  const resolved = noted === undefined ? undefined : lineAsks.byNote.get(noted);

  if (resolved !== undefined) {
    return {
      kind: CHAT_THREAD_LINE.CHAT,
      message,
      asked: resolved.asked,
      resolve: resolved.resolve,
    };
  }

  const withdraw = noted === undefined ? undefined : lineAsks.byWithdraw.get(noted);

  if (withdraw !== undefined) return { kind: CHAT_THREAD_LINE.CHAT, message, withdraw };
  const answers = message.answers ?? undefined;
  const asked = answers === undefined ? undefined : lineAsks.byMessage.get(answers.ask);

  return asked === undefined
    ? { kind: CHAT_THREAD_LINE.CHAT, message }
    : { kind: CHAT_THREAD_LINE.CHAT, message, asked };
}

type OpeningLine = { readonly kind: string } & Pick<ChatLineAnswer, "resolve" | "withdraw">;

function settlesThread(line: OpeningLine): boolean {
  return line.kind === CHAT_THREAD_LINE.CHAT && chatLineSettled(line) !== undefined;
}

export function chatLineOpens(line: OpeningLine, before: OpeningLine | undefined): boolean {
  if (line.kind !== CHAT_THREAD_LINE.CHAT || before === undefined) return false;

  return before.kind !== line.kind || settlesThread(line) || settlesThread(before);
}

type ChatTwinRow = Pick<ChatLaidMessage, "clientKey" | "inboxMessageId">;

interface ChatTwins {
  readonly ids: ReadonlySet<string>;
  readonly keys: ReadonlySet<string>;
}

function chatTwinsOf(held: readonly ChatTwinRow[]): ChatTwins {
  return {
    ids: new Set(held.flatMap(({ inboxMessageId }) => inboxMessageId ?? [])),
    keys: new Set(held.flatMap(({ clientKey }) => clientKey ?? [])),
  };
}

function twinsChatRow(message: Pick<InboxMessage, "id" | "clientKey">, twins: ChatTwins): boolean {
  return (
    twins.ids.has(message.id) ||
    twins.keys.has(message.id) ||
    (message.clientKey !== undefined && twins.keys.has(message.clientKey))
  );
}

interface LaidLine<Line> {
  readonly after: number;
  readonly createdAt: number;
  readonly id: string;
  readonly line: Line;
}

export type ChatThreadLineWithQuiet<Message, Item> =
  | ChatThreadLine<Message, Item>
  | ChatThreadQuietLine;

function answersSetup(message: InboxMessage, thread: readonly InboxMessage[]): boolean {
  const asked = message.answers?.ask;

  return (
    asked !== undefined &&
    thread.some((each) => each.id === asked && each.ask?.type === INBOX_ASK.SETUP)
  );
}

function withdrawRowsOf<Message extends ChatLaidMessage, Item extends Pick<InboxItem, "key">>(
  messages: readonly Message[],
  asks: readonly ChatThreadAsk<Item>[],
  at: ReadonlyMap<string, number>,
  drawnNotes: ReadonlySet<string>,
): ReadonlyMap<string, ChatAskQuiet> {
  const rows = new Map<string, ChatAskQuiet>();

  const known = new Set(
    asks.flatMap(({ resolves, quiet }) => [
      ...resolves.flatMap(({ note }) => (note === undefined ? [] : [note.id])),
      ...(quiet ?? []).flatMap(({ note }) => (note === undefined ? [] : [note.id])),
    ]),
  );

  for (const { item, quiet } of asks) {
    const asked = chatAskMessage(item);
    const floor = asked === undefined ? undefined : at.get(asked);

    if (floor === undefined) continue;

    for (const event of quiet ?? []) {
      if (event.kind !== CHAT_ASK_QUIET.WITHDRAWN || event.why === undefined) continue;

      if (event.note !== undefined && drawnNotes.has(event.note.id)) continue;

      const row = messages.find((message, index) => {
        const noted = message.inboxMessageId ?? undefined;

        return (
          index > floor &&
          !rows.has(message.id) &&
          message.authorKind === MANAGER_CHAT_AUTHOR.AGENT &&
          noted !== undefined &&
          !known.has(noted) &&
          (message.answers ?? undefined) === undefined &&
          message.createdAt === event.at &&
          message.text !== undefined &&
          withdrawnWhy(message.text) === event.why
        );
      });

      if (row !== undefined) rows.set(row.id, event);
    }
  }

  return rows;
}

function laidThreadLines<Message extends ChatLaidMessage, Item extends Pick<InboxItem, "key">>(
  messages: readonly Message[],
  asks: readonly ChatThreadAsk<Item>[],
  held: readonly ChatTwinRow[],
  withQuiet: boolean,
): readonly ChatThreadLineWithQuiet<Message, Item>[] {
  const at = new Map(messages.map((message, index) => [message.id, index] as const));
  const twins = chatTwinsOf(held);
  const drawnNotes = new Set(messages.flatMap((row) => row.inboxMessageId ?? []));
  const withdrawRows = withdrawRowsOf(messages, asks, at, drawnNotes);
  const keptWithdraws = new Set(withdrawRows.values());

  const laid = asks.flatMap(
    ({ item, thread, resolves, quiet }): LaidLine<ChatThreadLineWithQuiet<Message, Item>>[] => {
      const asked = chatAskMessage(item);

      if (asked === undefined) return [];
      const floor = at.get(asked) ?? -1;

      const afterAt = (createdAt: number) =>
        Math.max(
          floor,
          messages.findLastIndex((chat) => chat.createdAt <= createdAt),
        );

      const notes = new Set(resolves.flatMap(({ note }) => (note === undefined ? [] : [note.id])));

      const replies = thread.flatMap(
        (message): LaidLine<ChatThreadLineWithQuiet<Message, Item>>[] =>
          message.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
          !twinsChatRow(message, twins) &&
          !notes.has(message.id) &&
          !answersSetup(message, thread)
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

      const resolved = resolves.flatMap(
        (resolve): LaidLine<ChatThreadLineWithQuiet<Message, Item>>[] =>
          resolve.note !== undefined && drawnNotes.has(resolve.note.id)
            ? []
            : [
                {
                  after: afterAt(resolve.at),
                  createdAt: resolve.at,
                  id: resolve.id,
                  line: { kind: CHAT_THREAD_LINE.RESOLVED, item, thread, resolve },
                },
              ],
      );

      const quieted = (withQuiet ? (quiet ?? []) : []).flatMap(
        (event): LaidLine<ChatThreadLineWithQuiet<Message, Item>>[] =>
          (event.note !== undefined && drawnNotes.has(event.note.id)) || keptWithdraws.has(event)
            ? []
            : [
                {
                  after: afterAt(event.at),
                  createdAt: event.at,
                  id: event.key,
                  line: { kind: CHAT_THREAD_LINE.QUIET, key: event.key, quiet: event },
                },
              ],
      );

      return [...replies, ...resolved, ...quieted];
    },
  );

  const following = new Map<number, ChatThreadLineWithQuiet<Message, Item>[]>();

  for (const { after, line } of laid.toSorted(inboxThreadOrder)) {
    following.set(after, [...(following.get(after) ?? []), line]);
  }

  const inboxAfter = (index: number) => following.get(index) ?? [];
  const lineAsks = chatLineAsks(asks);

  return [
    ...inboxAfter(-1),
    ...messages.flatMap((message, index): ChatThreadLineWithQuiet<Message, Item>[] => [
      chatLineOf(message, lineAsks, withdrawRows),
      ...inboxAfter(index),
    ]),
  ];
}

function isQuietLine(line: { readonly kind: string }): line is ChatThreadQuietLine {
  return line.kind === CHAT_THREAD_LINE.QUIET;
}

export function chatThreadLines<
  Message extends ChatLaidMessage,
  Item extends Pick<InboxItem, "key">,
>(
  messages: readonly Message[],
  asks: readonly ChatThreadAsk<Item>[],
  held: readonly ChatTwinRow[] = messages,
): readonly ChatThreadLine<Message, Item>[] {
  return laidThreadLines(messages, asks, held, false).filter(
    (line): line is ChatThreadLine<Message, Item> => !isQuietLine(line),
  );
}

export function chatThreadLinesWithQuiet<
  Message extends ChatLaidMessage,
  Item extends Pick<InboxItem, "key">,
>(
  messages: readonly Message[],
  asks: readonly ChatThreadAsk<Item>[],
  held: readonly ChatTwinRow[] = messages,
): readonly ChatThreadLineWithQuiet<Message, Item>[] {
  return laidThreadLines(messages, asks, held, true);
}

export interface MergedChatThreadAsk {
  readonly messageId: string;
  readonly row: InboxRow;
  readonly messages: readonly InboxMessage[];
}

export function mergedChatThreadAsks(
  rows: ReadonlyMap<string, InboxRow>,
  threadAsks: readonly InboxItem[] | undefined,
  managerId: string,
  keptOf: (itemId: string) => readonly InboxMessage[] | undefined,
): readonly MergedChatThreadAsk[] {
  const fullByMessage =
    threadAsks === undefined || threadAsks.length === 0
      ? undefined
      : chatAsksByMessage(threadAsks, managerId);

  const messageIds = new Set([
    ...rows.keys(),
    ...(fullByMessage === undefined ? [] : fullByMessage.keys()),
  ]);

  return [...messageIds].flatMap((messageId): MergedChatThreadAsk[] => {
    const row = rows.get(messageId);
    const full = fullByMessage?.get(messageId);

    if (full === undefined) {
      if (row === undefined) return [];

      return [{ messageId, row, messages: inboxRowThread(row.digest, keptOf(row.id)) }];
    }

    if (row === undefined || full.revision > row.revision) {
      const fullRow = inboxRowOf(full);

      return [
        {
          messageId,
          row: fullRow,
          messages: full.thread ?? inboxDigestThread(fullRow.digest),
        },
      ];
    }

    return [
      {
        messageId,
        row,
        messages: inboxRowThread(row.digest, keptOf(row.id) ?? full.thread),
      },
    ];
  });
}

interface ChatAskedItem {
  readonly id: string;
  readonly title?: string;
  readonly digest?: Pick<InboxDigest, "tail" | "answeredAsk"> | undefined;
}

export interface ChatLineAnswer {
  readonly askThread?: readonly InboxMessage[];
  readonly askItem?: ChatAskedItem;
  readonly resolve?: ChatAskResolve;
  readonly withdraw?: ChatAskQuiet;
}

export function chatLineAnswer(
  line: Pick<
    Extract<ChatThreadLine<unknown, ChatAskedItem>, { kind: typeof CHAT_THREAD_LINE.CHAT }>,
    "asked" | "resolve" | "withdraw"
  >,
): ChatLineAnswer {
  return {
    ...(line.asked === undefined
      ? undefined
      : { askThread: line.asked.thread, askItem: line.asked.item }),
    ...(line.resolve === undefined ? undefined : { resolve: line.resolve }),
    ...(line.withdraw === undefined ? undefined : { withdraw: line.withdraw }),
  };
}

interface ChatStamp {
  readonly words: string;
  readonly ahead: boolean;
}

export interface ChatAnswerShown {
  readonly stamp?: ChatStamp;
  readonly values?: readonly { readonly label: string; readonly words: string }[];
  readonly ask?: InboxAnsweredAsk & {
    readonly itemId?: string | undefined;
    readonly title: string;
    readonly folded?: boolean | undefined;
  };
  readonly edit?: AnswerEdit;
  readonly title?: string;
}

export function chatLineSettled(
  line: Pick<ChatLineAnswer, "resolve" | "withdraw">,
): SettledSaid | undefined {
  if (line.resolve !== undefined) return SETTLED_SAID.RESOLVED;

  return line.withdraw === undefined ? undefined : SETTLED_SAID.WITHDREW;
}

function inboxEventNoteSaid(events: InboxThreadEventsAfter): ReadonlyMap<string, SettledSaid> {
  return new Map([
    ...[...inboxCloseNotes(events)].map((id) => [id, SETTLED_SAID.RESOLVED] as const),
    ...[...inboxWithdrawNotes(events)].map((id) => [id, SETTLED_SAID.WITHDREW] as const),
  ]);
}

export function inboxNoteSaid(item: InboxItem): ReadonlyMap<string, SettledSaid> {
  return inboxEventNoteSaid(inboxThreadEvents(item, item.thread ?? []));
}

export function chatAnswerShown(
  line: ChatLineAnswer & {
    readonly message: { readonly answers?: InboxAnswers | null };
  },
): ChatAnswerShown | undefined {
  const answers = line.message.answers ?? undefined;
  const thread = line.askThread ?? [];

  if (answers === undefined) {
    if (line.resolve === undefined) return undefined;
    const resolved = threadResolvedAsk(thread, line.resolve.key);

    return resolved === undefined
      ? undefined
      : {
          ask: {
            ask: resolved,
            draft: EMPTY_INBOX_DRAFT,
            ...(line.askItem === undefined ? undefined : { itemId: line.askItem.id }),
            title: line.askItem?.title ?? "",
            folded: true,
          },
        };
  }

  const askedBefore = digestAskedBefore(line.askItem?.digest);

  if (answerPicksNothing(answers)) {
    const edit = answerEditOf(thread, answers);
    const inWords = threadAnsweredInWords(thread, answers, askedBefore);
    const title = line.askItem?.title ?? "";

    if (edit === undefined && inWords === undefined) return undefined;

    return {
      ...(inWords === undefined
        ? undefined
        : {
            ask: {
              ...inWords,
              ...(line.askItem === undefined ? undefined : { itemId: line.askItem.id }),
              title,
              folded: true,
            },
          }),
      ...(edit === undefined ? undefined : { edit, title }),
    };
  }

  const sent = sentStamp(
    answers,
    thread.find((message) => message.id === answers.ask)?.ask ?? askedBefore?.get(answers.ask),
  );

  const stamp = { words: sent.words, ahead: sent.tone === ANSWER_TONE.AHEAD };
  const answered = threadAnsweredAsk(thread, answers, askedBefore);
  const edit = answerEditOf(thread, answers);

  const changes = edit === undefined ? undefined : { edit, title: line.askItem?.title ?? "" };

  if (answered !== undefined) {
    return {
      ask: {
        ...answered,
        ...(line.askItem === undefined ? undefined : { itemId: line.askItem.id }),
        title: line.askItem?.title ?? "",
      },
      ...changes,
    };
  }

  const values = (answers.values ?? []).map(({ label, value }) => ({
    label,
    words: fieldValueWords(value),
  }));

  return { stamp, ...(values.length === 0 ? undefined : { values }), ...changes };
}

export interface FeedThreadShown<Message> {
  readonly root: Message;
  readonly replies: readonly Message[];
  readonly replyCount: number;
}

export function feedThreadLines<
  Message extends ChatLaidMessage,
  Item extends Pick<InboxItem, "key">,
>(
  thread: FeedThreadShown<Message>,
  held: readonly Message[],
  asks: readonly ChatThreadAsk<Item>[],
): readonly ChatThreadLineWithQuiet<Message, Item>[] {
  const drawn = [thread.root, ...thread.replies];
  const firstShown = thread.replies[0]?.createdAt;
  const newest = Math.max(...drawn.map((message) => message.createdAt));
  const folding = thread.replyCount > thread.replies.length;
  const shownAt = (at: number) => !folding || firstShown === undefined || at >= firstShown;

  return chatThreadLinesWithQuiet(drawn, asks, held).filter((line) => {
    if (line.kind === CHAT_THREAD_LINE.CHAT) return true;

    if (line.kind === CHAT_THREAD_LINE.QUIET) return shownAt(line.quiet.at);

    if (line.kind === CHAT_THREAD_LINE.RESOLVED) return shownAt(line.resolve.at);

    if (line.message.answers === undefined) return line.message.createdAt >= newest;

    return shownAt(line.message.createdAt);
  });
}

export type ChatThreadReplier =
  | { readonly kind: typeof MANAGER_CHAT_AUTHOR.AGENT; readonly name: string }
  | {
      readonly kind: typeof MANAGER_CHAT_AUTHOR.PERSON;
      readonly userId: string | null;
      readonly name: string;
      readonly picture?: string;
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
      readonly slackAuthorPicture?: string;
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

  if (message.authorKind === MANAGER_CHAT_AUTHOR.AGENT)
    return { kind: MANAGER_CHAT_AUTHOR.AGENT, name: message.authorName };

  const person = {
    kind: MANAGER_CHAT_AUTHOR.PERSON,
    userId: message.authorUserId,
    name: message.authorName,
  };

  const picture = message.authorUserId === null ? message.slackAuthorPicture : undefined;

  return picture === undefined || picture === "" ? person : { ...person, picture };
}

export function chatThreadReplies<
  Message extends {
    readonly id: string;
    readonly createdAt: number;
    readonly inboxMessageId?: string | null;
    readonly authorKind: ManagerChatAuthor;
    readonly authorUserId: string | null;
    readonly authorName: string;
    readonly slackAuthorPicture?: string;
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

  const withdrawn = asks.flatMap(({ quiet }) =>
    (quiet ?? []).flatMap((event) => (event.note === undefined ? [] : [event.at])),
  );

  const latest = [...(summary.lastAt === null ? [] : [summary.lastAt]), ...times, ...withdrawn];

  return {
    count: summary.count + lines.length + withdrawn.length,
    lastAt: latest.length === 0 ? undefined : Math.max(...latest),
    repliers,
  };
}

export function chatWordsSent(left: InboxItem, words: string): boolean {
  const said = words.trim();

  if (said === "") return false;

  return inboxRowThread(inboxRowOf(left).digest, left.thread).some(
    (message) => message.author === INBOX_MESSAGE_AUTHOR.MEMBER && message.text.trim() === said,
  );
}

export function chatAskOf(item: InboxItem, readerId: string | undefined): ChatAsk | undefined {
  const asking = item.status === INBOX_STATUS.OPEN ? openAskOf(inboxAskingThread(item)) : undefined;

  const ask = asking !== undefined && knownAsk(asking.ask) ? asking.ask : undefined;

  if (ask === undefined) return undefined;

  const waitsOn = inboxWaitsOn(item);

  return readersItem(item, readerId) || waitsOn === undefined
    ? { kind: CHAT_ASK.READER, item, ask }
    : { kind: CHAT_ASK.OTHER, item, ask, waitsOn };
}

function latestAskHeld(
  row: InboxRow,
  kept: readonly InboxMessage[] | undefined,
  held: (thread: readonly InboxMessage[]) => ReadonlyMap<string, InboxKnownAsk>,
): InboxKnownAsk | undefined {
  const thread = inboxRowThread(row.digest, kept);
  const asked = thread.findLast((message) => message.ask !== undefined);

  return asked === undefined ? undefined : held(thread).get(asked.id);
}

export const CHAT_ASK_SURFACE = {
  CHAT: "chat",
  THREAD: "thread",
} as const;

export type ChatAskSurface = (typeof CHAT_ASK_SURFACE)[keyof typeof CHAT_ASK_SURFACE];

export function chatSetAsideAsk(
  row: InboxRow,
  kept: readonly InboxMessage[] | undefined,
  surface: ChatAskSurface,
): InboxKnownAsk | undefined {
  return surface === CHAT_ASK_SURFACE.THREAD
    ? latestAskHeld(row, kept, inboxSetAsideAsks)
    : undefined;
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
