import { DRAFTS_AND_SENT_WORDS } from "./drafts-sent-model.js";
import { fillInWords, INBOX_MISSING, WRITE_AN_ANSWER } from "./inbox-ask-words.js";
import { type InboxRow, threadNeedsReader } from "./inbox-digest.js";
import {
  type InboxDraft,
  inboxMissing,
  inboxThreadSend,
  withAllSteps,
  withPicks,
  withValue,
} from "./inbox-draft.js";
import {
  agentFeedEntries,
  FEED_ENTRY,
  type FeedAgent,
  type FeedEntry,
  feedOrder,
  inboxLineMessage,
} from "./inbox-feed-model.js";
import {
  AGENT_THREADS_WAITING_WORDS,
  type AgentThreadsLine,
  type InboxDecideAsk,
  type InboxKnownAsk,
  knownAsk,
  waitsOnReaderNow,
} from "./inbox-list-model.js";
import {
  answeredAsk,
  answerWords,
  INBOX_ASK,
  INBOX_FIELD,
  type InboxItem,
  type InboxMessage,
  openAskOf,
  recommendedLabels,
} from "./inbox-wire.js";
import {
  type ChatThreadAsk,
  type ChatThreadLineWithQuiet,
  chatThreadLinesWithQuiet,
} from "./manager-chat-ask.js";
import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import {
  type ThreadRead,
  threadLineMessage,
  threadMessagesOf,
  withThreadReplies,
} from "./manager-chat-thread-read.js";
import type { ManagerThreadView } from "./manager-threads-live.js";
import { cardNewLineOf, newLineBelowWrote, splittingReadThrough } from "./new-line-model.js";
import { UNSENT_SEND_KIND, type UnsentSendsSummary } from "./unsent-sends.js";
import { countWords } from "./words.js";

export const CATCH_UP_WORDS = {
  TITLE: "Catch up",
  SEND: "Send",
  SENT: "Sent",
  SKIP: "Skip",
  SKIP_DETAIL: "for now",
  UNDO: "Undo",
  PREVIOUS: "Previous",
  DONE: "Done",
  CLOSE: "Close",
  PICK_FIRST: "Pick an answer first",
  WRITE_REPLY: "Write a reply",
  ANSWER_IN_WORDS: "Answer in words",
  CAUGHT_UP: "All caught up",
  READING: "Reading what needs you",
  OPEN_THREAD: "Open thread",
} as const;

export const CATCH_UP_LEFT = {
  SENT: "sent",
  SKIPPED: "skipped",
  LATER: "later",
} as const;

export type CatchUpLeft = (typeof CATCH_UP_LEFT)[keyof typeof CATCH_UP_LEFT];

export const CATCH_UP_BACK = {
  UNDO: "undo",
  PREVIOUS: "previous",
} as const;

export type CatchUpBack =
  | {
      readonly kind: typeof CATCH_UP_BACK.UNDO;
      readonly id: string;
      readonly label: typeof CATCH_UP_WORDS.UNDO;
    }
  | {
      readonly kind: typeof CATCH_UP_BACK.PREVIOUS;
      readonly id: string;
      readonly label: typeof CATCH_UP_WORDS.PREVIOUS;
    };

export interface CatchUpRun {
  readonly order: readonly string[];
  readonly left: ReadonlyMap<string, CatchUpLeft>;
  readonly undo: readonly string[];
  readonly sent: ReadonlySet<string>;
  readonly recalled: ReadonlySet<string>;
}

export interface CatchUpDeck {
  readonly front: string | undefined;
  readonly behind: string | undefined;
  readonly remaining: number;
  readonly sent: number;
  readonly skipped: number;
  readonly later: number;
}

export const CATCH_UP_SEND = {
  SENDS: "sends",
  ALREADY_SENT: "already-sent",
  BLOCKED: "blocked",
} as const;

export type CatchUpSend =
  | {
      readonly kind: typeof CATCH_UP_SEND.SENDS;
      readonly draft: InboxDraft;
      readonly detail: string | undefined;
    }
  | { readonly kind: typeof CATCH_UP_SEND.ALREADY_SENT }
  | { readonly kind: typeof CATCH_UP_SEND.BLOCKED; readonly words: string };

type AnswerAsk = Extract<InboxKnownAsk, { type: typeof INBOX_ASK.ANSWER }>;

function touched(draft: InboxDraft): boolean {
  return (
    draft.note.trim() !== "" ||
    draft.attachments.length > 0 ||
    draft.choices.length > 0 ||
    draft.values.length > 0 ||
    draft.steps !== undefined ||
    draft.press !== undefined
  );
}

function recommendedPicks(ask: InboxDecideAsk, draft: InboxDraft): InboxDraft {
  const offered = new Set(ask.options.map((option) => option.label));
  const picks = recommendedLabels(ask).filter((label) => offered.has(label));

  if (picks.length === 0) return draft;

  return withPicks(draft, ask.multiple === true ? picks : picks.slice(0, 1));
}

function recommendedValues(ask: AnswerAsk, draft: InboxDraft): InboxDraft {
  return (ask.fields ?? []).reduce((held, field) => {
    const { recommended } = field;

    const offered =
      field.type === INBOX_FIELD.SELECT &&
      recommended !== undefined &&
      (field.options ?? []).includes(recommended);

    return offered ? withValue(held, field.label, recommended) : held;
  }, draft);
}

export interface CatchUpFold {
  readonly from: string | undefined;
  readonly newFrom: string | undefined;
}

export interface CatchUpChat {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly askedAt: number | undefined;
  readonly gap: boolean;
  readonly missing: number | undefined;
  readonly unread: boolean;
  readonly readThrough: number | null;
}

function saysNothing({ text, attachments, answers }: ManagerChatLiveMessage): boolean {
  return text.trim() === "" && attachments.length === 0 && (answers ?? null) === null;
}

function drawnInChat(message: ManagerChatLiveMessage): boolean {
  return message.settlesAsk !== true || !saysNothing(message);
}

export function catchUpChat(
  { key, thread = [], chatThread }: Pick<InboxItem, "key" | "thread" | "chatThread">,
  listed: ManagerThreadView | undefined,
  read: ThreadRead | undefined,
): CatchUpChat | undefined {
  if (chatThread === undefined) return undefined;

  const held =
    listed === undefined ? undefined : [listed.root, ...listed.askedEarlier, ...listed.replies];

  const known = withThreadReplies(held, threadMessagesOf(read))
    .filter((message) => (message.threadRoot ?? message.id) === chatThread && drawnInChat(message))
    .toSorted((one, other) => one.seq - other.seq);

  const counted = known.filter((message) => message.settlesAsk !== true).length;
  const own = new Set(thread.flatMap(({ id, clientKey }) => [id, clientKey ?? id]));
  const whole = read !== undefined && read.before === undefined && (read.gaps ?? []).length === 0;

  const missing = whole
    ? 0
    : listed === undefined
      ? undefined
      : Math.max(0, listed.replyCount + 1 - counted);

  return {
    messages: known.filter(
      (message) =>
        message.id !== key &&
        !own.has(message.inboxMessageId ?? "") &&
        !own.has(message.clientKey ?? ""),
    ),
    askedAt: known.find((message) => message.id === key)?.createdAt,
    gap: read === undefined ? missing !== 0 : !whole,
    missing,
    unread: listed?.unread === true,
    readThrough: listed?.readThrough ?? null,
  };
}

function catchUpLaid<Message extends { readonly at: number }>(
  chat: readonly Message[],
  own: readonly Message[],
): readonly Message[] {
  return [...chat, ...own].toSorted((one, other) => one.at - other.at);
}

export interface CatchUpOwn<Drawn> {
  readonly id: string;
  readonly createdAt: number;
  readonly own: Drawn;
}

export function catchUpLines<
  Drawn extends { readonly id: string; readonly at: number },
  Item extends Pick<InboxItem, "key">,
>(
  key: string,
  chat: readonly ManagerChatLiveMessage[],
  own: readonly Drawn[],
  asks: readonly ChatThreadAsk<Item>[],
): readonly ChatThreadLineWithQuiet<ManagerChatLiveMessage | CatchUpOwn<Drawn>, Item>[] {
  const rows = own.map((drawn, index) => ({
    id: index === 0 ? key : drawn.id,
    createdAt: drawn.at,
    own: drawn,
  }));

  return chatThreadLinesWithQuiet(
    [...chat, ...rows].toSorted((one, other) => one.createdAt - other.createdAt),
    asks,
  );
}

export function catchUpFold(
  { thread = [], unread, readThrough }: Pick<InboxItem, "thread" | "unread" | "readThrough">,
  readerId: string | undefined,
  held?: string | undefined,
  chat?: CatchUpChat | undefined,
): CatchUpFold {
  const own = thread.map((message) => inboxLineMessage(message, readerId));

  const lines = catchUpLaid(
    (chat?.messages ?? []).map((message) => threadLineMessage(message, readerId)),
    own.map((line, index) => (index === 0 ? { ...line, at: chat?.askedAt ?? line.at } : line)),
  );

  const [ownRoot, ...ownReplies] = own;
  const [root, ...replies] = lines;

  const marks = [
    cardNewLineOf({
      root: ownRoot,
      replies: ownReplies,
      unread: unread === true,
      readThrough: readThrough === undefined ? null : splittingReadThrough(own, readThrough),
    }),
    chat === undefined
      ? null
      : cardNewLineOf({
          root,
          replies,
          replyCount: replies.length + (chat.missing ?? 0),
          unread: chat.unread,
          readThrough: chat.readThrough,
        }),
  ];

  const newFrom = newLineBelowWrote(
    lines.find((line) => marks.some((mark) => mark?.id === line.id)) ?? null,
    { root: undefined, replies: lines, unread: true },
  )?.id;

  const starts = new Set([newFrom ?? lines.at(-1)?.id, openAskOf(thread)?.message.id, held]);

  return { from: lines.find((line) => starts.has(line.id))?.id, newFrom };
}

function entryAsks<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  keeps: (row: InboxRow) => boolean,
): readonly string[] {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return keeps(entry.item) ? [entry.item.id] : [];
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.asks.flatMap(({ item }) => (keeps(item) ? [item.id] : []));
    case FEED_ENTRY.AGENT_FAILED:
      return [];
  }
}

function picksDetail(choices: readonly string[]): string {
  const [only] = choices;

  return choices.length === 1 && only !== undefined ? only : `${choices.length} picked`;
}

function blockedWords(thread: readonly InboxMessage[], draft: InboxDraft): string {
  if (openAskOf(thread) === undefined) return CATCH_UP_WORDS.WRITE_REPLY;
  const missing = inboxMissing(thread, draft);

  switch (missing?.kind) {
    case INBOX_MISSING.FIELD:
      return fillInWords([missing.label]);
    case INBOX_MISSING.WORDS:
      return WRITE_AN_ANSWER;
    default:
      return CATCH_UP_WORDS.PICK_FIRST;
  }
}

export function catchUpAsks<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entries: readonly FeedEntry<Holder, Item, Agent>[],
  readerId: string | undefined,
  now: number,
): readonly string[] {
  return [
    ...new Set(
      feedOrder(undefined, entries).entries.flatMap((entry) =>
        entryAsks(entry, (row) => waitsOnReaderNow(row, readerId, now)),
      ),
    ),
  ];
}

export function managerInboxLine<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entries: readonly FeedEntry<Holder, Item, Agent>[],
  managerId: string,
  readerId: string | undefined,
  now: number,
): AgentThreadsLine | undefined {
  const waiting = catchUpAsks(agentFeedEntries(entries, managerId), readerId, now).length;

  return waiting === 0 ? undefined : { words: AGENT_THREADS_WAITING_WORDS, waiting };
}

export function catchUpOpenAsks<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entries: readonly FeedEntry<Holder, Item, Agent>[],
  readerId: string | undefined,
): readonly string[] {
  return [
    ...new Set(
      feedOrder(undefined, entries).entries.flatMap((entry) =>
        entryAsks(entry, (row) => threadNeedsReader(row, readerId)),
      ),
    ),
  ];
}

export function catchUpRun(order: readonly string[], startId?: string): CatchUpRun {
  const placed =
    startId !== undefined && order.includes(startId)
      ? [startId, ...order.filter((id) => id !== startId)]
      : order;

  return { order: placed, left: new Map(), undo: [], sent: new Set(), recalled: new Set() };
}

export function catchUpLeave(run: CatchUpRun, id: string, left: CatchUpLeft): CatchUpRun {
  const sent = left === CATCH_UP_LEFT.SENT ? new Set(run.sent).add(id) : run.sent;
  const kept = left === CATCH_UP_LEFT.SKIPPED && sent.has(id) ? CATCH_UP_LEFT.SENT : left;

  const recalled = run.recalled.has(id)
    ? new Set([...run.recalled].filter((item) => item !== id))
    : run.recalled;

  return {
    ...run,
    left: new Map(run.left).set(id, kept),
    undo: [...run.undo.filter((item) => item !== id), id],
    sent,
    recalled,
  };
}

function backAt(
  run: CatchUpRun,
  stillAsks: ReadonlySet<string> | undefined,
  stillOpen: ReadonlySet<string> | undefined,
): number {
  for (let index = run.undo.length - 1; index >= 0; index -= 1) {
    const id = run.undo[index];

    if (id === undefined) continue;
    const left = run.left.get(id);

    if (left === CATCH_UP_LEFT.SENT) {
      return index;
    }

    if (
      left === CATCH_UP_LEFT.LATER &&
      (stillOpen === undefined || stillOpen.has(id) || run.sent.has(id))
    ) {
      return index;
    }

    if (left === CATCH_UP_LEFT.SKIPPED && (stillAsks === undefined || stillAsks.has(id))) {
      return index;
    }
  }

  return -1;
}

export function catchUpBack(
  run: CatchUpRun,
  stillAsks: ReadonlySet<string> | undefined,
  stillOpen?: ReadonlySet<string> | undefined,
): CatchUpBack | undefined {
  const index = backAt(run, stillAsks, stillOpen);

  if (index === -1) return undefined;
  const id = run.undo[index];

  if (id === undefined) return undefined;

  return run.left.get(id) === CATCH_UP_LEFT.SENT
    ? { kind: CATCH_UP_BACK.PREVIOUS, id, label: CATCH_UP_WORDS.PREVIOUS }
    : { kind: CATCH_UP_BACK.UNDO, id, label: CATCH_UP_WORDS.UNDO };
}

export function catchUpUndo(
  run: CatchUpRun,
  stillAsks?: ReadonlySet<string> | undefined,
  stillOpen?: ReadonlySet<string> | undefined,
): CatchUpRun {
  const index = backAt(run, stillAsks, stillOpen);

  if (index === -1) return run;
  const id = run.undo[index];

  if (id === undefined) return run;
  const undo = run.undo.slice(0, index);

  if (run.left.get(id) === CATCH_UP_LEFT.SENT) {
    return { ...run, undo, recalled: new Set(run.recalled).add(id) };
  }

  const left = new Map(run.left);

  if (run.sent.has(id)) {
    left.set(id, CATCH_UP_LEFT.SENT);

    return { ...run, left, undo, recalled: new Set(run.recalled).add(id) };
  }

  left.delete(id);

  return { ...run, left, undo };
}

export function catchUpDeck(
  run: CatchUpRun,
  stillAsks: ReadonlySet<string> | undefined,
  restoring?: ReadonlySet<string> | undefined,
  stillOpen?: ReadonlySet<string> | undefined,
): CatchUpDeck {
  const restores = (id: string) =>
    restoring?.has(id) === true && (stillOpen === undefined || stillOpen.has(id));

  const waiting = run.order.filter(
    (id) =>
      run.recalled.has(id) ||
      (!run.left.has(id) && (stillAsks === undefined || stillAsks.has(id) || restores(id))),
  );

  const kinds = [...run.left.values()];

  return {
    front: waiting[0],
    behind: waiting[1],
    remaining: waiting.length,
    sent: run.sent.size,
    skipped: kinds.filter((kind) => kind === CATCH_UP_LEFT.SKIPPED).length,
    later: kinds.filter((kind) => kind === CATCH_UP_LEFT.LATER).length,
  };
}

export interface CatchUpMounting {
  readonly front: string | undefined;
  readonly behind: string | undefined;
  readonly leaving: string | undefined;
  readonly flying: string | undefined;
  readonly behindReady: boolean;
}

export function catchUpSlots(
  order: readonly string[],
  { front, behind, leaving, flying, behindReady }: CatchUpMounting,
): readonly string[] {
  const under = (behindReady || leaving !== undefined) && flying === undefined ? behind : undefined;

  const mounted = new Set([front, under, leaving].filter((id) => id !== undefined));

  if (mounted.size === 0) return [];

  const slots: string[] = [];

  for (let index = order.length - 1; index >= 0; index -= 1) {
    const id = order[index];

    if (id !== undefined && mounted.has(id)) slots.push(id);
  }

  return slots;
}

export function catchUpLeftWords(remaining: number): string {
  return `${remaining} left`;
}

export interface CatchUpDelivery {
  readonly queued: number;
  readonly failed: number;
  readonly inRunUnresolved?: number | undefined;
}

export function catchUpDelivery(
  sent: ReadonlySet<string>,
  unsent: Pick<UnsentSendsSummary, "queued" | "failed">,
): CatchUpDelivery {
  let queued = 0;
  let failed = 0;
  let inRunUnresolved = 0;

  for (const entry of unsent.queued) {
    if (entry.kind !== UNSENT_SEND_KIND.INBOX_MESSAGE) continue;
    const inRun = sent.has(entry.itemId);

    if (inRun || entry.answers !== undefined) {
      queued += 1;

      if (inRun) inRunUnresolved += 1;
    }
  }

  for (const entry of unsent.failed) {
    if (entry.kind !== UNSENT_SEND_KIND.INBOX_MESSAGE) continue;
    const inRun = sent.has(entry.itemId);

    if (inRun || entry.answers !== undefined) {
      failed += 1;

      if (inRun) inRunUnresolved += 1;
    }
  }

  return { queued, failed, inRunUnresolved };
}

export function catchUpDeliveryWords(delivery: CatchUpDelivery | undefined): string | undefined {
  if (delivery === undefined || (delivery.queued === 0 && delivery.failed === 0)) {
    return undefined;
  }

  const lines = [
    ...(delivery.queued > 0
      ? [
          `${countWords(delivery.queued, { one: "answer", many: "answers" })} will send when you're online.`,
        ]
      : []),
    ...(delivery.failed > 0
      ? [
          `${countWords(delivery.failed, { one: "answer", many: "answers" })} couldn't be sent. Check ${DRAFTS_AND_SENT_WORDS}.`,
        ]
      : []),
  ];

  return lines.join("\n");
}

export function catchUpTally(
  { sent, skipped, later }: Pick<CatchUpDeck, "sent" | "skipped" | "later">,
  delivery?: CatchUpDelivery,
): string {
  const unresolved = delivery?.inRunUnresolved ?? (delivery?.queued ?? 0) + (delivery?.failed ?? 0);
  const delivered = Math.max(0, sent - unresolved);

  const parts = [
    ...(delivered > 0 ? [`${countWords(delivered, { one: "answer", many: "answers" })} sent`] : []),
    ...(later > 0 ? [`${later} in Later`] : []),
    ...(skipped > 0 ? [`${skipped} skipped`] : []),
  ];

  const status = catchUpDeliveryWords(delivery);

  if (parts.length === 0) return status ?? "Nothing needs you right now.";

  const summary = `${parts.join(", ")}.`;

  return status === undefined ? summary : `${summary}\n${status}`;
}

export function catchUpSend(
  thread: readonly InboxMessage[],
  draft: InboxDraft,
  sentInRun: boolean,
): CatchUpSend {
  const ask = openAskOf(thread)?.ask;
  const known = ask !== undefined && knownAsk(ask) ? ask : undefined;
  const doing = known?.type === INBOX_ASK.DO;
  const sent = inboxThreadSend(thread, draft, doing, doing);

  if (sent === undefined) {
    const unwritten = draft.note.trim() === "" && draft.attachments.length === 0;

    if (sentInRun && ask === undefined && unwritten) return { kind: CATCH_UP_SEND.ALREADY_SENT };

    return { kind: CATCH_UP_SEND.BLOCKED, words: blockedWords(thread, draft) };
  }

  const detail = doing
    ? sent.answers === undefined
      ? undefined
      : answerWords(answeredAsk(known, sent.answers))
    : draft.choices.length > 0
      ? picksDetail(draft.choices)
      : known?.type === INBOX_ASK.DECIDE && draft.note.trim() !== ""
        ? CATCH_UP_WORDS.ANSWER_IN_WORDS
        : undefined;

  return { kind: CATCH_UP_SEND.SENDS, draft, detail };
}

export function catchUpDraft(ask: InboxKnownAsk, draft: InboxDraft): InboxDraft {
  if (touched(draft)) return draft;

  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return recommendedPicks(ask, draft);
    case INBOX_ASK.DO:
      return withAllSteps(ask, draft);
    case INBOX_ASK.ANSWER:
      return recommendedValues(ask, draft);
    case INBOX_ASK.SETUP:
      return draft;
  }
}

export interface CatchUpPressGate {
  readonly busy: () => boolean;
  readonly press: (
    front: string | undefined,
    commit: () => Promise<boolean | undefined> | undefined,
    onRefused: () => void,
  ) => Promise<boolean>;
  readonly left: (id: string) => void;
  readonly gone: (id: string) => void;
  readonly returning: (id: string, back: Promise<boolean | undefined> | undefined) => void;
}

export function catchUpPressGate(): CatchUpPressGate {
  let pressing: string | undefined;
  let flying: string | undefined;
  let returningId: string | undefined;
  let leftDuringPress = false;
  let goneDuringPress = false;

  const busy = () => pressing !== undefined || flying !== undefined || returningId !== undefined;

  return {
    busy,
    press: async (front, commit, onRefused) => {
      if (front === undefined || busy()) return false;
      pressing = front;
      leftDuringPress = false;
      goneDuringPress = false;

      let went: boolean | undefined;

      try {
        went = await commit();
      } finally {
        if (pressing === front) pressing = undefined;
      }

      if (went === true) {
        if (!goneDuringPress && flying === undefined) flying = front;

        return true;
      }

      if (!leftDuringPress && !goneDuringPress) onRefused();

      return false;
    },
    left: (id) => {
      flying = id;

      if (pressing === id) leftDuringPress = true;
    },
    gone: (id) => {
      if (flying === id) flying = undefined;

      if (pressing === id) goneDuringPress = true;
    },
    returning: (id, back) => {
      if (back === undefined) return;
      returningId = id;

      const clear = () => {
        if (returningId === id) returningId = undefined;
      };

      void back.then(clear, clear);
    },
  };
}
