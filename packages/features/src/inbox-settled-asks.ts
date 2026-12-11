import { Equal, Predicate } from "effect";
import {
  answeredDraft,
  answerOf,
  EMPTY_INBOX_DRAFT,
  editedAnswers,
  type InboxDraft,
} from "./inbox-draft.js";
import { answerPicksNothing, type InboxKnownAsk, knownAsk } from "./inbox-list-model.js";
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

export function threadAnsweredAsk(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
): InboxAnsweredAsk | undefined {
  return answeredAskOf(thread.find((message) => message.id === answers.ask)?.ask, answers);
}

export function threadAnsweredInWords(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
): InboxAnsweredAsk | undefined {
  const ask = thread.find((message) => message.id === answers.ask)?.ask;

  if (ask === undefined || !knownAsk(ask) || !askHasControls(ask) || !answerPicksNothing(answers)) {
    return undefined;
  }

  return { ask, draft: EMPTY_INBOX_DRAFT };
}

export function inboxAnsweredAsks(
  thread: readonly InboxMessage[],
  askedBefore: ReadonlyMap<string, InboxReadAsk> = new Map(),
): ReadonlyMap<string, InboxAnsweredAsk> {
  const byId = new Map(thread.map((message) => [message.id, message]));

  return new Map(
    thread.flatMap((message): (readonly [string, InboxAnsweredAsk])[] => {
      const answers = message.answers;

      if (answers === undefined) return [];

      const answered = answeredAskOf(
        byId.get(answers.ask)?.ask ?? askedBefore.get(answers.ask),
        answers,
      );

      return answered === undefined ? [] : [[message.id, answered]];
    }),
  );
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

function settledInWords(thread: readonly InboxMessage[], message: InboxMessage): boolean {
  const answers = answerOf(thread, message.id)?.answers;

  return (
    message.ask?.status === INBOX_ASK_STATUS.ANSWERED &&
    answers !== undefined &&
    answerPicksNothing(answers)
  );
}

function setAside(message: InboxMessage): boolean {
  const status = message.ask?.status;

  return status === INBOX_ASK_STATUS.WITHDRAWN || status === INBOX_ASK_STATUS.REPLACED;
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

export function inboxHeldAsks(thread: readonly InboxMessage[]): ReadonlyMap<string, InboxKnownAsk> {
  return asksHeldWhere(
    thread,
    (message, ask) => (setAside(message) && stepsShown(ask)) || settledInWords(thread, message),
  );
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
  return [
    ...inboxOpenAskFiles(item),
    ...[...inboxHeldAsks(item.thread ?? []).values()].flatMap(askOptionFiles),
  ];
}

export interface AnswerEdit {
  readonly asking: InboxAsking;
  readonly answered: InboxAnsweredAsk;
  readonly answers: InboxAnswers;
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
  return !answerPicksNothing(edit.answers);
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
