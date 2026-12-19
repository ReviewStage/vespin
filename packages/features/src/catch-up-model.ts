import { Predicate } from "effect";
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
import { FEED_ENTRY, type FeedAgent, type FeedEntry, feedOrder } from "./inbox-feed-model.js";
import {
  type InboxDecideAsk,
  type InboxKnownAsk,
  inboxItemPutOff,
  knownAsk,
} from "./inbox-list-model.js";
import {
  answeredAsk,
  answerOfBoolean,
  answerWords,
  INBOX_ASK,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
  inboxThreadRunStart,
  openAskOf,
  recommendedLabels,
} from "./inbox-wire.js";
import { linkLabels } from "./mention-link.js";
import { UNSENT_SEND_KIND, type UnsentSendsSummary } from "./unsent-sends.js";
import { countWords } from "./words.js";

export const CATCH_UP_WORDS = {
  TITLE: "Catch up",
  SEND: "Send",
  NEXT: "Next",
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
  ADVANCES: "advances",
  BLOCKED: "blocked",
} as const;

export type CatchUpSend =
  | {
      readonly kind: typeof CATCH_UP_SEND.SENDS;
      readonly draft: InboxDraft;
      readonly detail: string | undefined;
    }
  | { readonly kind: typeof CATCH_UP_SEND.ADVANCES }
  | { readonly kind: typeof CATCH_UP_SEND.BLOCKED; readonly words: string };

type AnswerAsk = Extract<InboxKnownAsk, { type: typeof INBOX_ASK.ANSWER }>;

function readersOwn(message: InboxMessage, readerId: string | undefined): boolean {
  return (
    readerId !== undefined &&
    message.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
    message.member?.userId === readerId
  );
}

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

export function catchUpNewFrom(
  item: Pick<InboxItem, "thread" | "unread" | "readThrough">,
  readerId: string | undefined,
): string | undefined {
  if (item.unread !== true) return undefined;
  const { readThrough } = item;
  const thread = item.thread ?? [];

  const first = thread.find(
    (message) =>
      (readThrough === undefined || message.createdAt > readThrough) &&
      !readersOwn(message, readerId),
  );

  return first === undefined || first === inboxThreadRunStart(thread) ? undefined : first.id;
}

function waitsOnReader(row: InboxRow, readerId: string | undefined, now: number): boolean {
  return threadNeedsReader(row, readerId) && !inboxItemPutOff(row, now);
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

  return choices.length === 1 && only !== undefined ? linkLabels(only) : `${choices.length} picked`;
}

function noteDetail(note: string): string | undefined {
  const plain = linkLabels(note).replace(/\s+/gu, " ").trim();

  return plain === "" ? undefined : plain;
}

function fieldValueWords(value: string | number | boolean): string {
  if (Predicate.isBoolean(value)) return answerOfBoolean(value);

  return String(value).replace(/\s+/gu, " ").trim();
}

function valuesDetail(values: InboxDraft["values"]): string | undefined {
  const parts = values
    .map(({ label, value }) => {
      const words = fieldValueWords(value);

      return words === "" ? undefined : `${label}: ${words}`;
    })
    .filter((part): part is string => part !== undefined);

  return parts.length === 0 ? undefined : parts.join(" · ");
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
        entryAsks(entry, (row) => waitsOnReader(row, readerId, now)),
      ),
    ),
  ];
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
  kept?: ReadonlySet<string> | undefined,
): CatchUpDeck {
  const waiting = run.order.filter(
    (id) =>
      run.recalled.has(id) ||
      (!run.left.has(id) &&
        (stillAsks === undefined || stillAsks.has(id) || kept?.has(id) === true)),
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

export function catchUpOnWords(count: number): string {
  return `Catch up on ${count}`;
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

function isEmptyDraft(draft: InboxDraft): boolean {
  return (
    draft.note.trim() === "" &&
    draft.choices.length === 0 &&
    draft.values.length === 0 &&
    draft.attachments.length === 0 &&
    draft.steps === undefined &&
    draft.press === undefined
  );
}

export interface CatchUpSendOptions {
  readonly revisited?: boolean | undefined;
  readonly edited?: boolean | undefined;
}

export function catchUpSend(
  thread: readonly InboxMessage[],
  draft: InboxDraft,
  options?: CatchUpSendOptions,
): CatchUpSend {
  const revisited = options?.revisited === true;

  if (revisited && options?.edited !== true) {
    return { kind: CATCH_UP_SEND.ADVANCES };
  }

  const ask = openAskOf(thread)?.ask;
  const known = ask !== undefined && knownAsk(ask) ? ask : undefined;
  const doing = known?.type === INBOX_ASK.DO;
  const sent = inboxThreadSend(thread, draft, doing, doing);

  if (sent === undefined) {
    const emptyForThread =
      ask === undefined
        ? draft.note.trim() === "" && draft.attachments.length === 0
        : revisited && isEmptyDraft(draft);

    if (emptyForThread) {
      return { kind: CATCH_UP_SEND.ADVANCES };
    }

    return { kind: CATCH_UP_SEND.BLOCKED, words: blockedWords(thread, draft) };
  }

  const primary = doing
    ? sent.answers === undefined
      ? undefined
      : answerWords(answeredAsk(known, sent.answers))
    : (sent.answers?.choices?.length ?? 0) > 0
      ? picksDetail(sent.answers?.choices ?? [])
      : valuesDetail(sent.answers?.values ?? []);

  const note = noteDetail(sent.text);

  const attached =
    sent.attachments.length > 0
      ? countWords(sent.attachments.length, { one: "attachment", many: "attachments" })
      : undefined;

  const parts = [primary, note, attached].filter((part): part is string => part !== undefined);
  const detail = parts.length > 0 ? parts.join(" · ") : undefined;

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
