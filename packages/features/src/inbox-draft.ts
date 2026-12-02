import { isWireString } from "@repo/wire";
import type { AgentAttachment } from "./agent-wire.js";
import { INBOX_MISSING, type InboxMissing } from "./inbox-ask-words.js";
import type { InboxRow } from "./inbox-digest.js";
import { type InboxDoAsk, inboxLineAsk, knownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_REPLY,
  INBOX_RESPONSE,
  type InboxAnswers,
  type InboxAsk,
  type InboxAsking,
  type InboxChoice,
  type InboxFieldValue,
  type InboxForm,
  type InboxFormValue,
  type InboxMessage,
  type InboxReadAsk,
  type InboxReply,
  type InboxReplyKind,
  type InboxResponse,
  inboxAnswersRefusal,
  inboxReplyRefusal,
  openAskOf,
  optionsCarryMedia,
} from "./inbox-wire.js";
import { markdownTree } from "./markdown-tree.js";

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

function replyKindOf(
  response: InboxResponse,
  draft: InboxDraft,
  press: InboxReplyKind | undefined,
): InboxReplyKind | undefined {
  if (press !== undefined) return press;

  if (response.type === INBOX_RESPONSE.APPROVAL || response.type === INBOX_RESPONSE.TODO) {
    return decidedOf(response, draft);
  }

  if (response.type === INBOX_RESPONSE.NONE) return INBOX_REPLY.ACKNOWLEDGED;

  if (response.type === INBOX_RESPONSE.CHOICE && draft.choices.length > 0) return INBOX_REPLY.CHOSE;

  if (response.type === INBOX_RESPONSE.FORM) {
    return formSendable(response, draft) ? INBOX_REPLY.SUBMITTED : undefined;
  }

  return draft.note.trim() === "" && draft.attachments.length === 0
    ? undefined
    : INBOX_REPLY.ANSWERED;
}

function sentValues(form: Pick<InboxForm, "fields">, draft: InboxDraft): readonly InboxFormValue[] {
  return form.fields.flatMap((field) => {
    const held = fieldValueOf(draft, field.label);

    const value =
      held === undefined ? (field.type === INBOX_FIELD.BOOLEAN ? false : undefined) : held;

    if (value === undefined) return [];
    const sent = isWireString(value) ? value.trim() : value;

    return sent === "" ? [] : [{ label: field.label, value: sent }];
  });
}

function formFilledIn(form: Pick<InboxForm, "fields">, draft: InboxDraft): boolean {
  const held = new Set(draft.values.map((value) => value.label));

  return sentValues(form, draft).some((value) => held.has(value.label));
}

function formSendable(form: Pick<InboxForm, "fields">, draft: InboxDraft): boolean {
  const sent = new Set(sentValues(form, draft).map((value) => value.label));

  if (form.fields.every((field) => field.required !== true || sent.has(field.label))) return true;

  if (draft.note.trim() !== "" || draft.attachments.length > 0) return true;

  return formFilledIn(form, draft);
}

export function inboxReply(
  response: InboxResponse,
  draft: InboxDraft,
  press?: InboxReplyKind,
): InboxReply | undefined {
  const reply = replyKindOf(response, draft, press);

  if (reply === undefined) return undefined;
  const note = draft.note.trim();

  if (note.length > INBOX_BOUNDS.MAX_NOTE_CHARS) return undefined;

  const answer: InboxReply = {
    reply,
    ...(reply === INBOX_REPLY.CHOSE ? { choices: draft.choices } : undefined),
    ...(response.type === INBOX_RESPONSE.FORM
      ? { values: sentValues(response, draft) }
      : undefined),
    ...(note === "" ? undefined : { note }),
  };

  return inboxReplyRefusal(response, answer, draft.attachments) === undefined ? answer : undefined;
}

export function inboxMissing(
  thread: readonly InboxMessage[],
  draft: InboxDraft,
): InboxMissing | undefined {
  if (inboxThreadSend(thread, draft) !== undefined) return undefined;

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

type InboxDecided = Extract<
  InboxResponse,
  { type: typeof INBOX_RESPONSE.APPROVAL | typeof INBOX_RESPONSE.TODO }
>;

function decisionsOf(
  response: InboxDecided,
): readonly { readonly reply: InboxReplyKind; readonly label: string }[] {
  const { ahead, back } = INBOX_PRESSES[response.type];

  return [ahead, back];
}

function decidedOf(response: InboxDecided, draft: InboxDraft): InboxReplyKind | undefined {
  const held = draft.choices[0];

  return decisionsOf(response).find((decision) => decision.reply === held)?.reply;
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

export function withPicks(draft: InboxDraft, choices: readonly string[]): InboxDraft {
  return choices.length > 0 && picksNone(draft)
    ? { ...draft, choices, press: undefined }
    : { ...draft, choices };
}

function shownSteps(ask: Pick<InboxDoAsk, "steps">): number {
  return Math.max(ask.steps.length, 1);
}

interface StepFence {
  readonly code: string;
  readonly lang: string | undefined;
}

type StepPartsResult = {
  readonly say: string;
  readonly fences: readonly StepFence[];
};

export function stepParts(step: string): StepPartsResult {
  const fences = markdownTree(step).children.filter(
    (node): node is Extract<typeof node, { type: "code" }> => node.type === "code",
  );

  const ends = [
    0,
    ...fences.flatMap((fence) => [
      fence.position?.start.offset ?? 0,
      fence.position?.end.offset ?? 0,
    ]),
    step.length,
  ];

  const runs = Array.from({ length: ends.length / 2 }, (_, at) =>
    step.slice(ends[2 * at], ends[2 * at + 1]).trim(),
  );

  return {
    say: runs.filter((run) => run !== "").join("\n\n"),
    fences: fences.map((fence) => ({ code: fence.value, lang: fence.lang ?? undefined })),
  };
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

function attachedAnswers(asking: InboxAsking, draft: InboxDraft): InboxAnswers | undefined {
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
      if (ask.fields !== undefined) {
        return formFilledIn({ fields: ask.fields }, draft)
          ? {
              ask: id,
              reply: INBOX_REPLY.SUBMITTED,
              values: sentValues({ fields: ask.fields }, draft),
            }
          : undefined;
      }

      return draft.note.trim() === "" && draft.attachments.length === 0
        ? undefined
        : { ask: id, reply: INBOX_REPLY.ANSWERED };
  }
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
): InboxThreadSend | undefined {
  const text = draft.note.trim();

  if (text.length > INBOX_BOUNDS.MAX_MESSAGE_CHARS) return undefined;
  const { attachments } = draft;
  const asking = openAskOf(thread);
  const answers = asking === undefined ? undefined : attachedAnswers(asking, draft);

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

const INBOX_PRESSES = {
  [INBOX_RESPONSE.APPROVAL]: {
    back: { reply: INBOX_REPLY.DECLINED, label: "Decline" },
    ahead: { reply: INBOX_REPLY.APPROVED, label: "Approve" },
  },
  [INBOX_RESPONSE.TODO]: {
    back: { reply: INBOX_REPLY.NOT_DONE, label: "Couldn't do it" },
    ahead: { reply: INBOX_REPLY.DONE, label: "Done" },
  },
} as const;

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
