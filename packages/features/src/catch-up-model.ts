import { type InboxDraft, withPicks, withValue } from "./inbox-draft.js";
import type { InboxDecideAsk, InboxKnownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
  inboxThreadRunStart,
  recommendedLabels,
} from "./inbox-wire.js";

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
    (draft.steps ?? []).length > 0 ||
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

export function catchUpDraft(ask: InboxKnownAsk, draft: InboxDraft): InboxDraft {
  if (touched(draft)) return draft;

  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return recommendedPicks(ask, draft);
    case INBOX_ASK.DO:
      return draft;
    case INBOX_ASK.ANSWER:
      return recommendedValues(ask, draft);
    case INBOX_ASK.SETUP:
      return draft;
  }
}
