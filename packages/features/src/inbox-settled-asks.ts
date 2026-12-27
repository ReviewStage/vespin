import { Equal, Predicate } from "effect";
import type { InboxDigest } from "./inbox-digest.js";
import {
  answeredDraft,
  answerOf,
  EMPTY_INBOX_DRAFT,
  editedAnswers,
  type InboxDraft,
} from "./inbox-draft.js";
import {
  answerPicksNothing,
  INBOX_THREAD_EVENT,
  type InboxKnownAsk,
  inboxThreadEvents,
  knownAsk,
} from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxAsk,
  type InboxAsking,
  type InboxField,
  type InboxFormValue,
  type InboxItem,
  type InboxMessage,
  type InboxOptionFile,
  type InboxReadAsk,
  knownOptionMedia,
  openAskOf,
} from "./inbox-wire.js";

export interface InboxAnsweredAsk {
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
}

export interface InboxShownAnswer extends InboxAnsweredAsk {
  readonly folded?: boolean | undefined;
}

export function shownSettledAnswer(
  picked: InboxAnsweredAsk | undefined,
  inWords: InboxAnsweredAsk | undefined,
  resolvedNote: InboxKnownAsk | undefined,
): InboxShownAnswer | undefined {
  if (picked !== undefined) return picked;

  if (inWords !== undefined) return { ...inWords, folded: true };

  return resolvedNote === undefined
    ? undefined
    : { ask: resolvedNote, draft: EMPTY_INBOX_DRAFT, folded: true };
}

function askHasControls(ask: InboxAsk): boolean {
  if (ask.type === INBOX_ASK.SETUP) return false;

  return ask.type !== INBOX_ASK.ANSWER || ask.fields !== undefined;
}

function fieldOfValue({ label, value }: InboxFormValue): InboxField {
  if (Predicate.isNumber(value)) return { type: INBOX_FIELD.NUMBER, label };

  if (Predicate.isBoolean(value)) return { type: INBOX_FIELD.BOOLEAN, label };

  return { type: INBOX_FIELD.TEXT, label };
}

function askOfAnswers(answers: InboxAnswers): InboxKnownAsk | undefined {
  const status = INBOX_ASK_STATUS.ANSWERED;
  const choices = answers.choices ?? [];
  const values = answers.values ?? [];

  switch (answers.reply) {
    case INBOX_REPLY.CHOSE:
    case INBOX_REPLY.APPROVED:
    case INBOX_REPLY.DECLINED:
      return choices.length === 0
        ? undefined
        : {
            type: INBOX_ASK.DECIDE,
            options: choices.map((label) => ({ label })),
            multiple: choices.length > 1,
            status,
          };
    case INBOX_REPLY.SUBMITTED:
      return values.length === 0
        ? undefined
        : { type: INBOX_ASK.ANSWER, fields: values.map(fieldOfValue), status };
    case INBOX_REPLY.DONE:
    case INBOX_REPLY.NOT_DONE:
    case INBOX_REPLY.ANSWERED:
    case INBOX_REPLY.ACKNOWLEDGED:
      return undefined;
  }
}

function answeredAskOf(
  asked: InboxReadAsk | undefined,
  answers: InboxAnswers,
): InboxAnsweredAsk | undefined {
  const ask = asked === undefined ? askOfAnswers(answers) : asked;

  if (ask === undefined || !knownAsk(ask) || !askHasControls(ask) || answerPicksNothing(answers)) {
    return undefined;
  }

  return { ask, draft: answeredDraft(ask, answers) };
}

function inWordsOf(
  asked: InboxReadAsk | undefined,
  answers: InboxAnswers,
): InboxAnsweredAsk | undefined {
  if (
    asked === undefined ||
    !knownAsk(asked) ||
    !askHasControls(asked) ||
    !answerPicksNothing(answers)
  ) {
    return undefined;
  }

  return { ask: asked, draft: EMPTY_INBOX_DRAFT };
}

export function digestAskedBefore(
  digest: Pick<InboxDigest, "tail" | "answeredAsk"> | undefined,
): ReadonlyMap<string, InboxReadAsk> | undefined {
  const askedId = digest?.tail.at(-1)?.answers?.ask;
  const answeredAsk = digest?.answeredAsk;

  return askedId === undefined || answeredAsk === undefined
    ? undefined
    : new Map([[askedId, answeredAsk]]);
}

function threadAskedOf(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
  askedBefore: ReadonlyMap<string, InboxReadAsk> | undefined,
): InboxReadAsk | undefined {
  return thread.find((message) => message.id === answers.ask)?.ask ?? askedBefore?.get(answers.ask);
}

export function threadAnsweredAsk(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
  askedBefore?: ReadonlyMap<string, InboxReadAsk>,
): InboxAnsweredAsk | undefined {
  return answeredAskOf(threadAskedOf(thread, answers, askedBefore), answers);
}

export function threadAnsweredInWords(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
  askedBefore?: ReadonlyMap<string, InboxReadAsk>,
): InboxAnsweredAsk | undefined {
  return inWordsOf(threadAskedOf(thread, answers, askedBefore), answers);
}

function answeredAsksBy(
  thread: readonly InboxMessage[],
  askedBefore: ReadonlyMap<string, InboxReadAsk>,
  settled: (asked: InboxReadAsk | undefined, answers: InboxAnswers) => InboxAnsweredAsk | undefined,
): ReadonlyMap<string, InboxAnsweredAsk> {
  const byId = new Map(thread.map((message) => [message.id, message]));

  return new Map(
    thread.flatMap((message): (readonly [string, InboxAnsweredAsk])[] => {
      const answers = message.answers;

      if (answers === undefined) return [];

      const answered = settled(byId.get(answers.ask)?.ask ?? askedBefore.get(answers.ask), answers);

      return answered === undefined ? [] : [[message.id, answered]];
    }),
  );
}

export function inboxAnsweredAsks(
  thread: readonly InboxMessage[],
  askedBefore: ReadonlyMap<string, InboxReadAsk> = new Map(),
): ReadonlyMap<string, InboxAnsweredAsk> {
  return answeredAsksBy(thread, askedBefore, answeredAskOf);
}

export function inboxAnsweredInWords(
  thread: readonly InboxMessage[],
  askedBefore: ReadonlyMap<string, InboxReadAsk> = new Map(),
): ReadonlyMap<string, InboxAnsweredAsk> {
  return answeredAsksBy(thread, askedBefore, inWordsOf);
}

export function inboxAnsweredMarks(thread: readonly InboxMessage[]): ReadonlySet<string> {
  return new Set(
    thread.flatMap((message) => {
      const ask = message.ask;

      if (ask?.status !== INBOX_ASK_STATUS.ANSWERED) return [];

      const answers = answerOf(thread, message.id)?.answers;

      if (answers === undefined) return [message.id];

      return knownAsk(ask) && (!askHasControls(ask) || answerPicksNothing(answers))
        ? [message.id]
        : [];
    }),
  );
}

function resolvedWithoutAnswer(message: InboxMessage): boolean {
  const ask = message.ask;

  return ask?.status === INBOX_ASK_STATUS.WITHDRAWN && ask.withdrawnReason === undefined;
}

function setAside(message: InboxMessage): boolean {
  const ask = message.ask;

  if (ask === undefined) return false;

  return (
    ask.status === INBOX_ASK_STATUS.REPLACED ||
    (ask.status === INBOX_ASK_STATUS.WITHDRAWN && ask.withdrawnReason !== undefined)
  );
}

function asksHeldWhere(
  thread: readonly InboxMessage[],
  held: (message: InboxMessage, ask: InboxKnownAsk) => boolean,
): ReadonlyMap<string, InboxKnownAsk> {
  return new Map(
    thread.flatMap((message): (readonly [string, InboxKnownAsk])[] => {
      const ask = message.ask;

      if (ask === undefined || !knownAsk(ask) || !askHasControls(ask)) return [];

      return held(message, ask) ? [[message.id, ask]] : [];
    }),
  );
}

function stepsShown(ask: InboxKnownAsk): boolean {
  return ask.type !== INBOX_ASK.DO || ask.steps.length > 0;
}

export function inboxSetAsideAsks(
  thread: readonly InboxMessage[],
): ReadonlyMap<string, InboxKnownAsk> {
  return asksHeldWhere(thread, (message, ask) => setAside(message) && stepsShown(ask));
}

export function threadResolvedAsk(
  thread: readonly InboxMessage[],
  askMessageId: string,
): InboxKnownAsk | undefined {
  const message = thread.find((each) => each.id === askMessageId);
  const ask = message?.ask;

  if (
    message === undefined ||
    ask === undefined ||
    !knownAsk(ask) ||
    !askHasControls(ask) ||
    !resolvedWithoutAnswer(message)
  ) {
    return undefined;
  }

  return ask;
}

export function inboxResolvedNoteAsks(
  item: InboxItem,
  thread: readonly InboxMessage[] = item.thread ?? [],
): ReadonlyMap<string, InboxKnownAsk> {
  const notes = new Map<string, InboxKnownAsk>();

  for (const lines of inboxThreadEvents(item, thread).values()) {
    for (const line of lines) {
      if (line.kind !== INBOX_THREAD_EVENT.RESOLVED || line.note === undefined) continue;
      const ask = threadResolvedAsk(thread, line.key);

      if (ask !== undefined) notes.set(line.note.id, ask);
    }
  }

  return notes;
}

function askOptionFiles(ask: InboxReadAsk | undefined): readonly InboxOptionFile[] {
  if (ask === undefined || !knownAsk(ask) || ask.type !== INBOX_ASK.DECIDE) return [];

  return ask.options.flatMap((option) =>
    knownOptionMedia(option).flatMap((piece) =>
      piece.type === INBOX_OPTION_MEDIA.FILE ? [piece] : [],
    ),
  );
}

export function inboxOpenAskFiles(item: InboxItem): readonly InboxOptionFile[] {
  return item.status === INBOX_STATUS.OPEN ? askOptionFiles(openAskOf(item.thread ?? [])?.ask) : [];
}

export function inboxAskCardFiles(item: InboxItem): readonly InboxOptionFile[] {
  const thread = item.thread ?? [];

  return [
    ...inboxOpenAskFiles(item),
    ...thread.flatMap((message) =>
      message.ask?.status === INBOX_ASK_STATUS.OPEN ? [] : askOptionFiles(message.ask),
    ),
  ];
}

export interface AnswerEdit {
  readonly asking: InboxAsking;
  readonly answered: InboxAnsweredAsk;
  readonly answers: InboxAnswers | undefined;
}

export function answerEditOf(
  thread: readonly InboxMessage[],
  answers: InboxAnswers | undefined,
): AnswerEdit | undefined {
  if (answers === undefined) return undefined;
  const message = thread.find((each) => each.id === answers.ask);
  const answered = threadAnsweredAsk(thread, answers) ?? threadAnsweredInWords(thread, answers);

  if (message?.ask === undefined || answered === undefined) return undefined;
  const { draft } = answered;
  const named = draft.press === INBOX_REPLY.CHOSE && draft.choices.length > 0;
  const seed = named ? { ...answered, draft: { ...draft, press: undefined } } : answered;

  return { asking: { message, ask: message.ask }, answered: seed, answers };
}

export function resolveEditOf(
  thread: readonly InboxMessage[],
  askMessageId: string,
): AnswerEdit | undefined {
  const message = thread.find((each) => each.id === askMessageId);
  const ask = threadResolvedAsk(thread, askMessageId);

  if (message === undefined || ask === undefined) return undefined;

  return {
    asking: { message, ask },
    answered: { ask, draft: EMPTY_INBOX_DRAFT },
    answers: undefined,
  };
}

function picksOf(draft: InboxDraft) {
  return {
    choices: draft.choices,
    values: draft.values,
    steps: draft.steps ?? [],
    press: draft.press,
  };
}

function repicked(edit: AnswerEdit, draft: InboxDraft): boolean {
  return !Equal.equals(picksOf(edit.answered.draft), picksOf(draft));
}

function keepsPicks(edit: AnswerEdit): boolean {
  return edit.answers !== undefined && !answerPicksNothing(edit.answers);
}

export function answerEdited(
  edit: AnswerEdit,
  draft: InboxDraft,
  words: string,
): InboxAnswers | undefined {
  if (!repicked(edit, draft)) return words === "" && keepsPicks(edit) ? edit.answers : undefined;
  const answers = editedAnswers(edit.asking, { ...draft, note: words });

  return answers === undefined || Equal.equals(answers, edit.answers) ? undefined : answers;
}

export function answerEditSaves(edit: AnswerEdit, draft: InboxDraft, words: string): boolean {
  if (!repicked(edit, draft)) return words !== "" || keepsPicks(edit);

  return editedAnswers(edit.asking, { ...draft, note: words }) !== undefined;
}
