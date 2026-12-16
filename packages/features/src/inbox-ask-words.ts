import { INBOX_ASK, type InboxAsk, type InboxAskRead } from "./inbox-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { countWords, TERM } from "./words.js";

const PART = " · ";

const SUMMARY_NAMES_MOST = 4;

export function askHeadWords(
  ask: InboxAsk | InboxAskRead,
  ticked: readonly number[] | undefined,
): string {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return ask.multiple === true ? "Pick any" : "Pick one";
    case INBOX_ASK.DO: {
      const shown = Math.max(ask.steps.length, 1);

      if (ticked === undefined || shown === 1) return "Steps";

      return `Steps${PART}${stepsDone(ticked, shown)} of ${shown}`;
    }

    case INBOX_ASK.ANSWER:
      return ask.fields === undefined ? "Your answer" : "Fill in";
    case INBOX_ASK.SETUP:
      return ask.title;
  }
}

function askNames(ask: InboxAsk | InboxAskRead): readonly string[] {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return ask.options.map((option) => option.label);
    case INBOX_ASK.DO:
      return [];
    case INBOX_ASK.ANSWER:
      return (ask.fields ?? []).map((field) => field.label);
    case INBOX_ASK.SETUP:
      return [];
  }
}

export function askSummaryWords(ask: InboxAsk | InboxAskRead): string {
  const head = askHeadWords(ask, undefined);
  const names = askNames(ask);
  const shown = names.slice(0, SUMMARY_NAMES_MOST);
  const rest = names.length - shown.length;
  const more = rest === 0 ? [] : [`${rest} more`];

  return names.length === 0 ? head : `${head}${PART}${[...shown, ...more].join(", ")}`;
}

export function unpickedAskWords(ask: InboxAsk | InboxAskRead): string {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return `${countWords(ask.options.length, TERM.OPTION)}, none picked`;
    case INBOX_ASK.DO:
      return `${countWords(Math.max(ask.steps.length, 1), TERM.STEP)}, none checked`;
    case INBOX_ASK.ANSWER:
      return `${countWords((ask.fields ?? []).length, TERM.FIELD)}, none filled in`;
    case INBOX_ASK.SETUP:
      return ask.title;
  }
}

export const WRITE_AN_ANSWER = "Write an answer";

export const ANSWER_IN_THREAD = "Answer…";

export function fillInWords(labels: readonly string[]): string {
  return `Fill in ${labels.join(", ")}`;
}

export const INBOX_MISSING = {
  OPTION: "option",
  FIELD: "field",
  WORDS: "words",
} as const;

export type InboxMissing =
  | { readonly kind: typeof INBOX_MISSING.OPTION }
  | { readonly kind: typeof INBOX_MISSING.FIELD; readonly label: string }
  | { readonly kind: typeof INBOX_MISSING.WORDS };

export function missingWords(missing: InboxMissing): string {
  switch (missing.kind) {
    case INBOX_MISSING.OPTION:
      return "Pick an option.";
    case INBOX_MISSING.FIELD:
      return `${fillInWords([missing.label])}.`;
    case INBOX_MISSING.WORDS:
      return `${WRITE_AN_ANSWER}.`;
  }
}

export function unnamedStep(at: number): string {
  return `Step ${at + 1}`;
}

export const STEP_WORDS = {
  LIST: "Steps",
  SELECT_ALL: "Select all",
} as const;

function stepsDone(ticked: Iterable<number>, total: number): number {
  return new Set([...ticked].filter((at) => at >= 0 && at < total)).size;
}

export function stepsDoneWords(ticked: Iterable<number>, total: number): string {
  return `${stepsDone(ticked, total)} of ${total} done`;
}

export const INBOX_BOX_WORDS = {
  NOTE_PLACEHOLDER: "Add a note",
  REPLY_PLACEHOLDER: "Reply",
  SEND: "Send",
  SENDING: "Sending",
  GOT_IT: "Got it",
  START_THREAD: "Start thread",
  NEW_THREAD_PLACEHOLDER: "Start a new thread",
  SEND_AS_NEW: "Send as a new thread to",
} as const;

export function sendPicksWords(picks: number, ask: InboxAsk): string {
  if (picks === 0 || ask.type === INBOX_ASK.ANSWER) return INBOX_BOX_WORDS.SEND;

  return `${INBOX_BOX_WORDS.SEND} ${countWords(picks, ask.type === INBOX_ASK.DO ? TERM.STEP : TERM.PICK)}`;
}

export const RESOLVE = "Resolve";

export const NEWER_APP_ASK = `Answer this in a newer ${PRODUCT_NAME}.`;
