import { isWireString } from "@repo/wire";
import type { AgentAttachment } from "./agent-wire.js";
import { INBOX_MISSING, type InboxMissing } from "./inbox-ask-words.js";
import type { InboxRow } from "./inbox-digest.js";
import { type InboxDoAsk, inboxLineAsk, knownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_REPLY,
  type InboxAnswers,
  type InboxAsk,
  type InboxAsking,
  type InboxChoice,
  type InboxFieldValue,
  type InboxForm,
  type InboxFormValue,
  type InboxMessage,
  type InboxReadAsk,
  type InboxReplyKind,
  inboxAnswersRefusal,
  openAskOf,
  optionsCarryMedia,
} from "./inbox-wire.js";

export interface InboxDraft {
  readonly choices: readonly string[];
  readonly values: readonly InboxFormValue[];
  readonly note: string;
  readonly attachments: readonly AgentAttachment[];
  readonly steps?: readonly number[] | undefined;
  readonly press?: InboxReplyKind | undefined;
}

export const EMPTY_INBOX_DRAFT: InboxDraft = { choices: [], values: [], note: "", attachments: [] };

export function fieldValueOf(draft: InboxDraft, label: string): InboxFieldValue | undefined {
  return draft.values.find((each) => each.label === label)?.value;
}

export function withValue(
  draft: InboxDraft,
  label: string,
  value: InboxFieldValue | undefined,
): InboxDraft {
  const others = draft.values.filter((each) => each.label !== label);

  return { ...draft, values: value === undefined ? others : [...others, { label, value }] };
}

function sentValues(form: Pick<InboxForm, "fields">, draft: InboxDraft): readonly InboxFormValue[] {
  return form.fields.flatMap((field) => {
    const value = fieldValueOf(draft, field.label);

    if (value === undefined) return [];
    const sent = isWireString(value) ? value.trim() : value;

    return sent === "" ? [] : [{ label: field.label, value: sent }];
  });
}

function formFilledIn(form: Pick<InboxForm, "fields">, draft: InboxDraft): boolean {
  return sentValues(form, draft).length > 0;
}

export function inboxMissing(
  thread: readonly InboxMessage[],
  draft: InboxDraft,
  wordsAnswer = false,
  ticksAnswer = false,
): InboxMissing | undefined {
  if (inboxThreadSend(thread, draft, wordsAnswer, ticksAnswer) !== undefined) return undefined;

  if (draft.note.trim() !== "" || draft.attachments.length > 0) return undefined;
  const asking = openAskOf(thread);

  if (asking === undefined || !knownAsk(asking.ask)) return undefined;
  const { ask } = asking;

  switch (ask.type) {
    case INBOX_ASK.DECIDE:
    case INBOX_ASK.DO:
      return { kind: INBOX_MISSING.OPTION };
    case INBOX_ASK.ANSWER: {
      if (ask.fields === undefined) return { kind: INBOX_MISSING.WORDS };
      const sent = new Set(sentValues({ fields: ask.fields }, draft).map((value) => value.label));
      const empty = ask.fields.filter((field) => !sent.has(field.label));
      const first = empty.find((field) => field.required === true) ?? empty[0];

      return first === undefined ? undefined : { kind: INBOX_MISSING.FIELD, label: first.label };
    }
  }
}

export function withChoice(
  choice: Pick<InboxChoice, "multiple">,
  draft: InboxDraft,
  label: string,
): InboxDraft {
  const picking = picksNone(draft) ? { ...draft, press: undefined } : draft;

  if (choice.multiple !== true) return { ...picking, choices: [label] };

  const choices = picking.choices.includes(label)
    ? picking.choices.filter((each) => each !== label)
    : [...picking.choices, label];

  return { ...picking, choices };
}

export function picksNone(draft: Pick<InboxDraft, "choices" | "press">): boolean {
  return draft.press === INBOX_REPLY.CHOSE && draft.choices.length === 0;
}

export function withNoneOfThese(draft: InboxDraft): InboxDraft {
  return picksNone(draft)
    ? { ...draft, press: undefined }
    : { ...draft, choices: [], press: INBOX_REPLY.CHOSE };
}

export function answerWithBox(answer: InboxDraft, box: InboxDraft, startsNew = false): InboxDraft {
  return startsNew ? answer : { ...answer, note: box.note, attachments: box.attachments };
}

export function withPicks(draft: InboxDraft, choices: readonly string[]): InboxDraft {
  return choices.length > 0 && picksNone(draft)
    ? { ...draft, choices, press: undefined }
    : { ...draft, choices };
}

function shownSteps(ask: Pick<InboxDoAsk, "steps">): number {
  return Math.max(ask.steps.length, 1);
}

function tickedSteps(draft: Pick<InboxDraft, "steps">): readonly number[] {
  return [...new Set(draft.steps ?? [])].toSorted((a, b) => a - b);
}

function everyStep(ask: Pick<InboxDoAsk, "steps">): readonly number[] {
  return Array.from({ length: shownSteps(ask) }, (_, at) => at);
}

function everyStepTicked(
  ask: Pick<InboxDoAsk, "steps">,
  draft: Pick<InboxDraft, "steps">,
): boolean {
  const ticked = new Set(tickedSteps(draft));

  return everyStep(ask).every((at) => ticked.has(at));
}

export function doDecision(
  ask: Pick<InboxDoAsk, "steps">,
  draft: Pick<InboxDraft, "steps" | "press">,
): InboxReplyKind | undefined {
  if (draft.press === INBOX_REPLY.DONE || draft.press === INBOX_REPLY.NOT_DONE) return draft.press;

  return everyStepTicked(ask, draft) ? INBOX_REPLY.DONE : undefined;
}

export function shownTicks(
  ask: Pick<InboxDoAsk, "steps">,
  draft: Pick<InboxDraft, "steps" | "press">,
): readonly number[] {
  return draft.press === INBOX_REPLY.DONE ? everyStep(ask) : tickedSteps(draft);
}

export function withStep(
  ask: Pick<InboxDoAsk, "steps">,
  draft: InboxDraft,
  at: number,
): InboxDraft {
  const ticked = shownTicks(ask, draft);

  if (!ticked.includes(at)) return { ...draft, steps: [...ticked, at] };
  const steps = ticked.filter((each) => each !== at);

  return draft.press === INBOX_REPLY.DONE
    ? { ...draft, steps, press: undefined }
    : { ...draft, steps };
}

export const ALL_STEPS = {
  NONE: "none",
  SOME: "some",
  ALL: "all",
} as const;

export type AllSteps = (typeof ALL_STEPS)[keyof typeof ALL_STEPS];

export function allStepsTicked(
  ask: Pick<InboxDoAsk, "steps">,
  draft: Pick<InboxDraft, "steps" | "press">,
): AllSteps {
  const ticked = new Set(shownTicks(ask, draft));
  const count = everyStep(ask).filter((at) => ticked.has(at)).length;

  if (count === 0) return ALL_STEPS.NONE;

  return count === shownSteps(ask) ? ALL_STEPS.ALL : ALL_STEPS.SOME;
}

export function withAllSteps(ask: Pick<InboxDoAsk, "steps">, draft: InboxDraft): InboxDraft {
  const steps = allStepsTicked(ask, draft) === ALL_STEPS.ALL ? [] : everyStep(ask);

  return { ...draft, steps, press: undefined };
}

export function withTick(
  ask: Pick<InboxDoAsk, "steps">,
  draft: InboxDraft,
  at: number,
): InboxDraft {
  return { ...withStep(ask, draft, at), press: undefined };
}

export function withDoPress(
  ask: Pick<InboxDoAsk, "steps">,
  draft: InboxDraft,
  reply: typeof INBOX_REPLY.DONE | typeof INBOX_REPLY.NOT_DONE,
): InboxDraft {
  if (doDecision(ask, draft) !== reply) return { ...draft, press: reply };
  const released = { ...draft, press: undefined };

  return reply === INBOX_REPLY.DONE && everyStepTicked(ask, released)
    ? { ...released, steps: [] }
    : released;
}

function pickedAnswers(asking: InboxAsking, draft: InboxDraft): InboxAnswers | undefined {
  const { ask } = asking;

  if (!knownAsk(ask)) return undefined;
  const id = asking.message.id;

  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      if (draft.choices.length > 0) {
        return { ask: id, reply: INBOX_REPLY.CHOSE, choices: draft.choices };
      }

      return picksNone(draft) && optionsCarryMedia(ask)
        ? { ask: id, reply: INBOX_REPLY.CHOSE, choices: [] }
        : undefined;
    case INBOX_ASK.DO: {
      const decision = doDecision(ask, draft);
      const named = (steps: readonly number[]) => steps.filter((at) => at < ask.steps.length);

      if (decision === INBOX_REPLY.DONE) {
        return { ask: id, reply: decision, steps: named(everyStep(ask)) };
      }

      const ticked = named(tickedSteps(draft));

      if (decision === INBOX_REPLY.NOT_DONE) return { ask: id, reply: decision, steps: ticked };

      return ticked.length === 0
        ? undefined
        : { ask: id, reply: INBOX_REPLY.ANSWERED, steps: ticked };
    }

    case INBOX_ASK.ANSWER:
      return ask.fields !== undefined && formFilledIn({ fields: ask.fields }, draft)
        ? {
            ask: id,
            reply: INBOX_REPLY.SUBMITTED,
            values: sentValues({ fields: ask.fields }, draft),
          }
        : undefined;
    case INBOX_ASK.SETUP:
      return draft.press === undefined ? undefined : { ask: id, reply: draft.press };
  }
}

function attachedAnswers(
  asking: InboxAsking,
  draft: InboxDraft,
  wordsAnswer: boolean,
  ticksAnswer: boolean,
): InboxAnswers | undefined {
  const picked = pickedAnswers(asking, draft);

  if (
    picked !== undefined ||
    !wordsAnswer ||
    !knownAsk(asking.ask) ||
    asking.ask.type === INBOX_ASK.SETUP
  ) {
    return picked;
  }

  if (ticksAnswer && asking.ask.type === INBOX_ASK.DO) {
    return { ask: asking.message.id, reply: INBOX_REPLY.NOT_DONE, steps: [] };
  }

  return draft.note.trim() === "" && draft.attachments.length === 0
    ? undefined
    : { ask: asking.message.id, reply: INBOX_REPLY.ANSWERED };
}

export function answeredDraft(ask: InboxAsk, answers: InboxAnswers): InboxDraft {
  const titleStep = ask.type === INBOX_ASK.DO && ask.steps.length === 0;
  const done = answers.reply === INBOX_REPLY.DONE;

  return {
    ...EMPTY_INBOX_DRAFT,
    choices: answers.choices ?? [],
    values: answers.values ?? [],
    steps: titleStep ? (done ? [0] : []) : (answers.steps ?? []),
    press: answers.reply,
  };
}

export function editedAnswers(asking: InboxAsking, draft: InboxDraft): InboxAnswers | undefined {
  const answers = attachedAnswers(asking, draft, true, true);

  if (answers === undefined || !knownAsk(asking.ask)) return undefined;

  return inboxAnswersRefusal(asking.ask, answers, draft.note, draft.attachments) === undefined
    ? answers
    : undefined;
}

export function askNumberedPick(
  ask: InboxReadAsk,
  draft: InboxDraft,
  number: number,
): InboxDraft | undefined {
  if (!knownAsk(ask) || ask.type !== INBOX_ASK.DECIDE) return undefined;
  const option = ask.options[number - 1];

  return option === undefined ? undefined : withChoice(ask, draft, option.label);
}

export interface InboxThreadSend {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly answers?: InboxAnswers;
}

export function inboxThreadSend(
  thread: readonly InboxMessage[],
  draft: InboxDraft,
  wordsAnswer = false,
  ticksAnswer = false,
): InboxThreadSend | undefined {
  const text = draft.note.trim();

  if (text.length > INBOX_BOUNDS.MAX_MESSAGE_CHARS) return undefined;
  const { attachments } = draft;
  const asking = openAskOf(thread);

  const answers =
    asking === undefined ? undefined : attachedAnswers(asking, draft, wordsAnswer, ticksAnswer);

  if (asking === undefined || answers === undefined || !knownAsk(asking.ask)) {
    return text === "" && attachments.length === 0 ? undefined : { text, attachments };
  }

  const refusal = inboxAnswersRefusal(asking.ask, answers, text, attachments);

  return refusal === undefined ? { text, attachments, answers } : undefined;
}

export function answerOf(
  thread: readonly InboxMessage[],
  messageId: string,
): InboxMessage | undefined {
  return thread.find((message) => message.answers?.ask === messageId);
}

export function inboxShownTicks(
  item: InboxRow,
  draft: Pick<InboxDraft, "steps" | "press"> | undefined,
): readonly number[] {
  if (draft === undefined) return [];
  const ask = inboxLineAsk(item);

  if (ask === undefined || ask.type !== INBOX_ASK.DO) return draft.steps ?? [];

  return shownTicks(ask, draft);
}

export interface CarriedDraft {
  readonly words: string;
  readonly files: readonly AgentAttachment[];
}

export interface DraftEnd {
  readonly room: () => boolean;
  readonly take: () => CarriedDraft | undefined;
  readonly lay: (draft: CarriedDraft) => void;
}

export function carryDraft(from: DraftEnd, to: DraftEnd): void {
  if (!to.room()) return;
  const carried = from.take();

  if (carried !== undefined) to.lay(carried);
}

export function inboxDraftCarried(draft: InboxDraft): CarriedDraft | undefined {
  return draft.note === "" && draft.attachments.length === 0
    ? undefined
    : { words: draft.note, files: draft.attachments };
}
